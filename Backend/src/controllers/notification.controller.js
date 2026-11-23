import { Notification } from "../models/Notification.model.js";
import { AppError } from "../utils/AppError.js";
import { objectId } from "../validators/user.validators.js";
import { listNotificationsQuery } from "../validators/session.validators.js";
import { publicNotification } from "../services/notification.service.js";

export const list = async (req, res) => {
  const { unread, page, limit } = listNotificationsQuery.parse(req.query);
  const filter = { user: req.user._id };
  if (unread === true) filter.readAt = null;
  if (unread === false) filter.readAt = { $ne: null };
  const [rows, total, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Notification.countDocuments(filter),
    Notification.countDocuments({ user: req.user._id, readAt: null }),
  ]);
  res.json({
    success: true,
    data: { notifications: rows.map(publicNotification), unreadCount, pagination: { page, limit, total, pages: Math.ceil(total / limit) } },
  });
};

export const unreadCount = async (req, res) => {
  res.json({ success: true, data: { unreadCount: await Notification.countDocuments({ user: req.user._id, readAt: null }) } });
};

export const markRead = async (req, res) => {
  const n = await Notification.findOneAndUpdate(
    { _id: objectId.parse(req.params.id), user: req.user._id },
    { $set: { readAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!n) throw new AppError(404, "NOTIFICATION_NOT_FOUND", "Notification not found");
  res.json({ success: true, data: { notification: publicNotification(n) } });
};

export const markAllRead = async (req, res) => {
  const r = await Notification.updateMany({ user: req.user._id, readAt: null }, { $set: { readAt: new Date() } });
  res.json({ success: true, data: { updated: r.modifiedCount } });
};
