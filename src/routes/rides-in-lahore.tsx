import { createFileRoute } from "@tanstack/react-router";
import { LahoreTool, toolHead } from "@/components/home/LahoreTools";

export const Route = createFileRoute("/rides-in-lahore")({
  head: () => toolHead(false),
  component: () => <LahoreTool key="rides-in-lahore" driving={false} />,
});
