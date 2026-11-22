import { Setting } from "../models/Setting.model.js";
import { DISCOUNT_KEY, getDiscountTiers } from "../services/order.service.js";
import { recordAudit } from "../services/audit.service.js";

export const getTiers = async (req, res) => {
  res.json({ success: true, data: { tiers: await getDiscountTiers() } });
};

export const putTiers = async (req, res) => {
  const before = await getDiscountTiers();
  const tiers = req.body.tiers.slice().sort((a, b) => a.minModules - b.minModules);
  const setting = await Setting.findOneAndUpdate(
    { key: DISCOUNT_KEY },
    { value: tiers, updatedBy: req.user._id },
    { upsert: true, returnDocument: "after" },
  );
  await recordAudit(req, {
    action: "setting.discount-tiers",
    entityType: "setting",
    entityId: setting._id,
    changes: [{ field: "discountTiers", from: before, to: tiers }],
  });
  res.json({ success: true, data: { tiers } });
};
