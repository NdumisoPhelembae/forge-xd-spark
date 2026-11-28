// Display helpers shared by the Visibility Gap components.

export const PERIODS = [
  { value: 1, label: "Last 28 days" },
  { value: 3, label: "Last 3 months" },
  { value: 6, label: "Last 6 months" },
  { value: 12, label: "Last 12 months" },
  { value: 16, label: "Last 16 months" },
];

export const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
