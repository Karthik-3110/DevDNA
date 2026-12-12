const mongoose = require("mongoose");

// Durable idempotency record for GitHub webhook deliveries. A unique delivery
// ID prevents retries from queuing the same push twice, even across restarts.
const webhookDeliverySchema = new mongoose.Schema({
  deliveryId: { type: String, required: true, unique: true, index: true },
  event: { type: String, default: "" },
  owner: { type: String, default: "" },
  repository: { type: String, default: "" },
  branch: { type: String, default: "" },
  receivedAt: { type: Date, default: Date.now },
});

// GitHub retries deliveries for a limited time; retaining IDs for a week is
// plenty and keeps the collection small.
webhookDeliverySchema.index({ receivedAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });

module.exports =
  mongoose.models.WebhookDelivery || mongoose.model("WebhookDelivery", webhookDeliverySchema);
