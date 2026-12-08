export type Report = {
  id: string;
  dataset_id: string;
  title: string;
  content: string;
  created_at: string;
};

export type ReportJob = {
  job_id: string;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
  result: Report | null;
  error: string | null;
};
