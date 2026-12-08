import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { parseReport } from "../services/reportParser";
import api from "../services/api";
import ReportsPage from "./ReportsPage";

vi.mock("../services/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));

describe("report parsing", () => {
  it("reads structured report content", () => {
    const report = parseReport(JSON.stringify({ executive_summary: "Grounded summary", data_quality: { missing_values: 2 } }));

    expect(report?.executive_summary).toBe("Grounded summary");
    expect(report?.data_quality?.missing_values).toBe(2);
  });

  it("rejects malformed report content", () => {
    expect(parseReport("not json")).toBeNull();
  });
});

it("opens a saved report and sends the selected dataset UUID when generating a report", async () => {
  const datasetId = "542a75cf-f5be-4f51-bd28-bb4cdc7f08c9";
  const report = {
    id: "d43f84cf-c349-4cee-b930-d16e26b139d1", dataset_id: datasetId, title: "Saved report",
    created_at: "2026-01-01", content: JSON.stringify({ executive_summary: "Grounded summary" }),
  };
  vi.mocked(api.get).mockResolvedValueOnce({ data: { items: [{ id: datasetId, name: "Sales" }] } })
    .mockResolvedValueOnce({ data: [report] });
  vi.mocked(api.post).mockResolvedValue({ data: { job_id: "job-1", status: "PENDING" } });
  render(<MemoryRouter><ReportsPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: /Saved report/ }));
  expect(screen.getByRole("heading", { name: "Grounded summary" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Generate report" }));
  await screen.findByText("PENDING");
  expect(api.post).toHaveBeenCalledWith("/api/reports/jobs", { dataset_id: datasetId, title: "Analytical report" });
});
