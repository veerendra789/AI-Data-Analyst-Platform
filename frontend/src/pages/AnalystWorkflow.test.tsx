import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import App from "../App";
import api from "../services/api";
import type { Dataset } from "../types/datasets";

const storage = vi.hoisted(() => ({ upload: vi.fn().mockResolvedValue({ error: null }) }));
vi.mock("../lib/supabase", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: "test-user" } } } }) },
    storage: { from: () => storage },
  },
}));
vi.mock("../context/useAuth", () => ({
  useAuth: () => ({ user: { name: "Test Analyst" }, isLoading: false }),
}));
vi.mock("../services/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));

it("uploads a CSV and submits analysis and reporting requests with the same dataset UUID", async () => {
  const dataset: Dataset = {
    id: "542a75cf-f5be-4f51-bd28-bb4cdc7f08c9", name: "Sales", original_filename: "sales.csv",
    row_count: 1, column_count: 1, file_size: 11, status: "READY", columns: [],
    created_at: "2026-01-01", updated_at: "2026-01-01",
  };
  const datasetPath = `/api/datasets/${dataset.id}`;
  const storagePath = `datasets/test-user/${dataset.id}/sales.csv`;
  let uploaded = false;
  vi.mocked(api.get).mockImplementation(async (path) => {
    if (path.startsWith("/api/reports") || path.startsWith("/api/analysis/history")) return { data: [] };
    if (path === datasetPath) return { data: dataset };
    if (path === `${datasetPath}/preview`) {
      return { data: { columns: ["revenue"], rows: [{ revenue: "10" }], total_rows: 1, returned_rows: 1 } };
    }
    return { data: { items: uploaded ? [dataset] : [] } };
  });
  vi.mocked(api.post).mockImplementation(async (path, body) => {
    if (path === "/api/datasets/upload/init") {
      return { data: { dataset_id: dataset.id, storage_path: storagePath } };
    }
    if (path === "/api/datasets/upload/complete") {
      uploaded = true;
      return { data: dataset };
    }
    if (typeof body !== "object" || body === null
      || !("dataset_id" in body) || body.dataset_id !== dataset.id) {
      throw new Error("The API requires the original dataset UUID");
    }
    if (path === "/api/reports/jobs") {
      return { data: { job_id: "report-job", status: "PENDING" } };
    }
    if (path !== "/api/analysis/query") {
      throw new Error("Unexpected endpoint");
    }
    return { data: {
      insight: "Total revenue was 10.", columns: ["revenue"], rows: [{ revenue: 10 }], chart: { type: "table" },
    } };
  });

  render(<MemoryRouter initialEntries={["/dashboard"]}><App /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("link", { name: "Add dataset" }));
  const file = new File(["revenue\n10\n"], "sales.csv", { type: "text/csv" });
  fireEvent.change(screen.getByLabelText("Upload CSV"), { target: { files: [file] } });
  fireEvent.click(await screen.findByRole("link", { name: /Sales/ }));
  expect(storage.upload).toHaveBeenCalledWith(storagePath, file, { contentType: "text/csv", upsert: false });
  expect(api.post).toHaveBeenCalledWith("/api/datasets/upload/complete", { dataset_id: dataset.id });
  fireEvent.click(await screen.findByRole("link", { name: "AI Analyst" }));
  await screen.findByRole("heading", { name: "Ask Sales" });
  const question = "What is the total revenue?";
  fireEvent.change(screen.getByPlaceholderText("Ask a question about this data..."), { target: { value: question } });
  fireEvent.click(screen.getByRole("button", { name: "Send question" }));
  expect(api.post).toHaveBeenCalledWith("/api/analysis/query", { dataset_id: dataset.id, question });
  expect(await within(await screen.findByRole("table")).findByText("10")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("link", { name: "Back to dataset" }));
  fireEvent.click(await screen.findByRole("link", { name: "All datasets" }));
  fireEvent.click(screen.getByRole("link", { name: "Home" }));
  fireEvent.click(within(await screen.findByRole("navigation", { name: "Primary navigation" })).getByRole("link", { name: "Reports" }));
  await screen.findByRole("option", { name: "Sales" });
  fireEvent.click(screen.getByRole("button", { name: "Generate report" }));
  expect(api.post).toHaveBeenCalledWith("/api/reports/jobs", { dataset_id: dataset.id, title: "Analytical report" });
  await screen.findByText("PENDING");
});
