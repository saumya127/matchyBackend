import { Counter } from "../models/counter.model.js";

const PAGE_VIEWS = "page-views";

export async function recordPageView(_request, response) {
  try {
    const counter = await Counter.findByIdAndUpdate(PAGE_VIEWS, { $inc: { count: 1 } }, { new: true, upsert: true });
    return response.json({ count: counter.count });
  } catch (error) {
    console.error("Page view count failed:", error);
    return response.status(500).json({ error: "Unable to record the page view." });
  }
}
