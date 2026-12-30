import { createFileRoute } from "@tanstack/react-router";
import { LahoreTool, toolHead } from "@/components/home/LahoreTools";

export const Route = createFileRoute("/drive-in-lahore")({
  head: () => toolHead(true),
  component: () => <LahoreTool key="drive-in-lahore" driving={true} />,
});
