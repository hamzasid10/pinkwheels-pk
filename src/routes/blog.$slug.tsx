import { createFileRoute, notFound } from "@tanstack/react-router";
import { getArticle } from "@/components/home/blogData";
import { guideHead, RideGuide } from "@/components/home/RideGuide";

export const Route = createFileRoute("/blog/$slug")({
  loader: async ({params}) => {
    const post = await getArticle(params.slug);
    if (!post) throw notFound();
    return post;
  },
  head: ({loaderData}) => loaderData ? guideHead(loaderData) : {},
  component: BlogPost,
});
function BlogPost() {
  return <RideGuide article={Route.useLoaderData()}/>;
}
