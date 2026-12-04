import { Order } from "../models/Order.model.js";
import { AppError, forbidden } from "../utils/AppError.js";
import { hasRole } from "../utils/roles.js";
import { objectId } from "../validators/user.validators.js";
import { listOrdersQuery } from "../validators/order.validators.js";
import { currencyOf } from "../utils/geo.js";
import { cancelOrder, createOrder, markPaid, priceCart } from "../services/order.service.js";
import { recordAudit } from "../services/audit.service.js";

export const publicOrder = (o) => ({
  id: String(o._id),
  number: o.number,
  userId: String(o.user?._id ?? o.user),
  ...(o.user?.userName ? { user: { id: String(o.user._id), name: o.user.userName } } : {}),
  currency: o.currency,
  items: o.items.map((i) => ({
    type: i.type,
    courseId: String(i.course),
    moduleId: i.module ? String(i.module) : null,
    title: i.title,
    courseTitle: i.courseTitle,
    unitPrice: i.unitPrice,
    discount: i.discount,
    credit: i.credit,
    amount: i.amount,
  })),
  subtotal: o.subtotal,
  discountPercent: o.discountPercent,
  discountTotal: o.discountTotal,
  creditTotal: o.creditTotal,
  total: o.total,
  status: o.status,
  paymentMethod: o.paymentMethod ?? null,
  paymentReference: o.paymentReference ?? null,
  paidAt: o.paidAt ?? null,
  cancelledAt: o.cancelledAt ?? null,
  createdAt: o.createdAt,
  updatedAt: o.updatedAt,
});

const isAdmin = (u) => hasRole(u, "SuperAdmin");

const loadOrderFor = async (user, id) => {
  const order = await Order.findById(objectId.parse(id));
  // Other people's orders look like they do not exist.
  if (!order || (!isAdmin(user) && String(order.user) !== String(user._id))) {
    throw new AppError(404, "ORDER_NOT_FOUND", "Order not found");
  }
  return order;
};

// Only Students buy courses (SuperAdmins grant access instead).
const assertStudent = (user) => {
  if (!hasRole(user, "Student")) throw forbidden("Only students can purchase courses", "STUDENTS_ONLY");
};

// Price preview for the cart. Writes nothing.
export const quote = async (req, res) => {
  assertStudent(req.user);
  const priced = await priceCart(req.user, req.body.items, currencyOf(req));
  res.json({
    success: true,
    data: {
      quote: {
        ...priced,
        items: priced.items.map((i) => ({ ...i, course: String(i.course), module: i.module ? String(i.module) : null })),
      },
    },
  });
};

export const create = async (req, res) => {
  assertStudent(req.user);
  const order = await createOrder(req.user, req.body.items, currencyOf(req));
  res.status(201).json({ success: true, data: { order: publicOrder(order) } });
};

export const list = async (req, res) => {
  const { page, limit, user, ...rest } = listOrdersQuery.parse(req.query);
  const filter = { ...rest };
  if (isAdmin(req.user)) {
    if (user) filter.user = user;
  } else {
    filter.user = req.user._id;
  }
  const [orders, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("user", "userName"),
    Order.countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: { orders: orders.map(publicOrder), pagination: { page, limit, total, pages: Math.ceil(total / limit) } },
  });
};

export const get = async (req, res) => {
  const order = await loadOrderFor(req.user, req.params.id);
  await order.populate("user", "userName");
  res.json({ success: true, data: { order: publicOrder(order) } });
};

export const cancel = async (req, res) => {
  const order = await loadOrderFor(req.user, req.params.id);
  const cancelled = await cancelOrder(order._id, req.user);
  await recordAudit(req, {
    action: "order.cancel",
    entityType: "order",
    entityId: cancelled._id,
    meta: { number: cancelled.number },
  });
  res.json({ success: true, data: { order: publicOrder(cancelled) } });
};

// SuperAdmin: record that payment was received. Creates the enrollments.
export const pay = async (req, res) => {
  const order = await markPaid(objectId.parse(req.params.id), req.user, req.body);
  await recordAudit(req, {
    action: "order.pay",
    entityType: "order",
    entityId: order._id,
    changes: [{ field: "status", from: "pending", to: "paid" }],
    meta: { number: order.number, method: req.body.method, reference: req.body.reference ?? null, total: order.total, currency: order.currency },
  });
  res.json({ success: true, data: { order: publicOrder(order) } });
};
