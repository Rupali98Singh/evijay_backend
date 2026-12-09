
import Support from "../models/Support.js";
import User from "../models/User.js";
import { addAuditLog } from "../utils/audit.js";
import { createNotificationSafely } from "../utils/notify.js";

// CREATE TICKET (ADMIN / PARTNER)
export const createTicket = async (req, res) => {
  try {
    const {
      name,
      subject,
      category,
      priority,
      description,
    } = req.body;

    if (!subject || !description) {
      return res.status(400).json({
        success: false,
        message: "Subject and description are required",
      });
    }

    const ticket = await Support.create({
      ticketId: `TKT-${Date.now()}`,
      user: req.user._id,
      userRole: req.user.role,
      name: name || req.user.name || "User",
      subject,
      category,
      priority,
      description,
    });
    await Promise.all(
      ["operations_admin", "support_staff"].map((role) =>
        createNotificationSafely(
          {
            role,
            title: "New support ticket",
            message: `${ticket.ticketId}: ${ticket.subject}`,
            type: "support",
            link: "/admin/support",
          },
          "Support ticket"
        )
      )
    );

    res.status(201).json({
      success: true,
      message: "Support ticket created successfully",
      ticket,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// GET TICKETS
export const getTickets = async (req, res) => {
  try {
    const filter = ["admin", "super_admin", "operations_admin"].includes(
      req.user.role
    )
      ? {}
      : req.user.role === "support_staff"
        ? { assignedTo: req.user._id }
        : { user: req.user._id };

    const tickets = await Support.find(filter)
      .populate("assignedTo", "name email role")
      .sort({ createdAt: -1 });
    const canSeeInternalNotes = [
      "admin",
      "super_admin",
      "operations_admin",
      "support_staff",
    ].includes(req.user.role);
    const visibleTickets = tickets.map((ticket) => {
      const data = ticket.toObject();
      if (!canSeeInternalNotes) {
        data.activity = data.activity.filter(
          (entry) => entry.visibility === "public"
        );
      }
      return data;
    });

    res.status(200).json({
      success: true,
      tickets: visibleTickets,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getSupportAssignees = async (_req, res) => {
  try {
    const assignees = await User.find(
      { role: "support_staff", status: "active" },
      "name email"
    ).sort({ name: 1 });
    return res.status(200).json({ success: true, assignees });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const addTicketActivity = async (req, res) => {
  try {
    const message = String(req.body.message || "").trim();
    const visibility = req.body.visibility === "internal" ? "internal" : "public";
    const staffRoles = [
      "admin",
      "super_admin",
      "operations_admin",
      "support_staff",
    ];
    if (!message || message.length > 4000) {
      return res.status(400).json({
        success: false,
        message: "Message must be between 1 and 4000 characters",
      });
    }
    if (visibility === "internal" && !staffRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Only support staff can add internal notes",
      });
    }

    const filter = { _id: req.params.id };
    if (req.user.role === "support_staff") {
      filter.assignedTo = req.user._id;
    } else if (["partner", "client"].includes(req.user.role)) {
      filter.user = req.user._id;
    }
    const ticket = await Support.findOne(filter);
    if (!ticket) {
      return res.status(404).json({
        success: false,
        message: "Ticket not found",
      });
    }
    if (ticket.status === "Resolved") {
      return res.status(409).json({
        success: false,
        message: "Resolved tickets cannot receive new messages",
      });
    }

    ticket.activity.push({
      author: req.user._id,
      authorName: req.user.name || "User",
      authorRole: req.user.role,
      message,
      visibility: staffRoles.includes(req.user.role) ? visibility : "public",
    });
    await ticket.save();
    await addAuditLog({
      req,
      action: "support.activity_added",
      entityType: "support_ticket",
      entityId: ticket._id,
      after: { visibility, authorRole: req.user.role },
    });
    if (
      visibility === "public" &&
      req.user._id.toString() !== ticket.user.toString()
    ) {
      await createNotificationSafely(
        {
          user: ticket.user,
          role: ticket.userRole,
          title: "Support ticket updated",
          message: `${ticket.ticketId} has a new reply.`,
          type: "support",
          link: ticket.userRole === "partner" ? "/partner" : "/client",
        },
        "Support reply"
      );
    }
    const canSeeInternalNotes = staffRoles.includes(req.user.role);
    const data = ticket.toObject();
    if (!canSeeInternalNotes) {
      data.activity = data.activity.filter(
        (entry) => entry.visibility === "public"
      );
    }
    return res.status(201).json({
      success: true,
      message: "Ticket reply added",
      ticket: data,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// UPDATE TICKET
export const updateTicketStatus = async (req, res) => {
  try {
    const allowedStatuses = [
      "Open",
      "In Progress",
      "Resolved",
    ];
    const canAssign = ["admin", "super_admin", "operations_admin"].includes(
      req.user.role
    );
    const { status, assignedTo } = req.body;

    if (status !== undefined && !allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid ticket status",
      });
    }

    if (status === undefined && assignedTo === undefined) {
      return res.status(400).json({
        success: false,
        message: "Provide a status or assignee update",
      });
    }

    if (assignedTo !== undefined && !canAssign) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to assign tickets",
      });
    }

    const filter = { _id: req.params.id };
    if (req.user.role === "support_staff") {
      filter.assignedTo = req.user._id;
    }
    const ticket = await Support.findOne(filter);

    if (!ticket) {
      return res.status(404).json({
        success: false,
        message: "Ticket not found",
      });
    }

    if (status !== undefined) ticket.status = status;
    if (assignedTo !== undefined) {
      if (assignedTo === null || assignedTo === "") {
        ticket.assignedTo = null;
      } else {
        const assignee = await User.findOne({
          _id: assignedTo,
          role: "support_staff",
          status: "active",
        });
        if (!assignee) {
          return res.status(400).json({
            success: false,
            message: "Select an active support staff account",
          });
        }
        ticket.assignedTo = assignee._id;
      }
    }
    await ticket.save();
    await ticket.populate("assignedTo", "name email role");
    await addAuditLog({
      req,
      action: "support.ticket_updated",
      entityType: "support_ticket",
      entityId: ticket._id,
      after: { status: ticket.status, assignedTo: ticket.assignedTo?._id || null },
    });
    if (assignedTo && ticket.assignedTo?._id) {
      await createNotificationSafely(
        {
          user: ticket.assignedTo._id,
          role: "support_staff",
          title: "Support ticket assigned",
          message: `${ticket.ticketId}: ${ticket.subject}`,
          type: "support",
          link: "/admin/support",
        },
        "Support assignment"
      );
    }
    if (status !== undefined) {
      await createNotificationSafely(
        {
          user: ticket.user,
          role: ticket.userRole,
          title: "Support ticket status changed",
          message: `${ticket.ticketId} is now ${ticket.status}.`,
          type: "support",
          link: ticket.userRole === "partner" ? "/partner" : "/client",
        },
        "Support status"
      );
    }

    res.status(200).json({
      success: true,
      message: "Ticket updated successfully",
      ticket,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// Support history remains part of the operational record.
export const deleteTicket = async (req, res) => {
  return res.status(409).json({
    success: false,
    message: "Support tickets are retained as operational history. Resolve the ticket instead.",
  });
};
