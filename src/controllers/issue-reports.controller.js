import { IssueReport } from "../models/issue-report.model.js";

export async function createIssueReport(request, response) {
  const { name, email, description } = request.body || {};
  if (![name, email, description].every((value) => typeof value === "string" && value.trim())) {
    return response.status(400).json({ error: "Name, email, and issue description are required." });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return response.status(400).json({ error: "Please enter a valid email address." });
  }

  try {
    await IssueReport.create({ name, email, description });
    return response.status(201).json({ message: "Thanks for reporting this. I’ll take a look soon." });
  } catch (error) {
    console.error("Issue report failed:", error);
    return response.status(500).json({ error: "Unable to submit the issue report right now." });
  }
}
