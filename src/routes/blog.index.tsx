import { createFileRoute } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { BlogCards } from "@/components/home/BlogCards";
import { OpenWheelLogo } from "@/components/home/OpenWheelLogo";
import { posts, guides } from "@/components/home/blogData";

const title="Pink Wheel Blog | Riding and Driving in Lahore";
const description="Practical guides for women in Lahore on campus pickups, commuting costs, shared rides, driver tips and trip safety.";
const url="https://pinkwheelpk.com/blog";
const size=12;
export const Route = createFileRoute("/blog/")({
  validateSearch: (q:Record<string,unknown>) => {
    const n=Number(q["page"]);
    return {page: Number.isSafeInteger(n) && n>1 && n<=Math.ceil(posts.length/size) ? n : 1};
  },
  loaderDeps: ({search})=>({page:search.page}),
  loader: ({deps})=>deps.page,
  head: ({loaderData:page})=>{
    const canonical=page && page>1 ? url+"?page="+page : url;
    const heading=page && page>1 ? title+" | Page "+page : title;
    const cover=posts[0]?.image;
    return {links:[{rel:"canonical",href:canonical}],
      meta:[{title:heading},{name:"description",content:description},{property:"og:title",content:heading},{property:"og:url",content:canonical},{property:"og:description",content:description},...(cover ? [{property:"og:image",content:new URL(cover,url).href}] : [])],
      scripts:[{type:"application/ld+json",children:JSON.stringify({"@context":"https://schema.org","@type":"Blog",name:"Pink Wheel Blog",url,description})}]};
  },
  component: Blog,
});
function Blog(){
  const page=Route.useLoaderData();
  return <div className="min-h-screen bg-[#fffbfc] font-sans text-[#30232b]">
    <div className="mx-auto max-w-6xl px-5 pb-16">
      <header className="flex items-center justify-between gap-2 py-6">
        <a href="/" aria-label="Pink Wheel home"><OpenWheelLogo className="text-base sm:text-xl"/></a>
        <a className="flex items-center gap-2 py-3 text-sm font-semibold" href="/"><ArrowLeft size={16}/>Home</a>
      </header>
      <main>
        <h1 className="mt-10 font-sans text-5xl font-semibold tracking-tight sm:text-7xl">Pink Wheel <span className="text-[#af426f]">Blog</span></h1>
        <p className="mt-5 max-w-xl text-lg leading-relaxed text-[#695461]">{description}</p><nav aria-label="Lahore travel calculators" className="mt-4 flex flex-wrap gap-x-5 gap-y-3 text-sm font-semibold text-[#96365c] underline underline-offset-4"><a href="/rides-in-lahore">Lahore commute calculator</a><a href="/drive-in-lahore">Driver earnings calculator</a></nav>
        <h2 className="mt-12 mb-6 font-sans text-2xl font-semibold">{page===1?"Latest articles":"Earlier articles"}</h2>
        <BlogCards items={posts.slice((page-1)*size,page*size)}/>
        <nav aria-label="Blog pages" className="mt-8 flex gap-6 font-semibold text-[#96365c]">
          {page>1 && <a href={page===2?"/blog":"/blog?page="+(page-1)}>← Newer articles</a>}
          {page*size<posts.length && <a href={"/blog?page="+(page+1)}>Older articles →</a>}
        </nav>
        <h2 className="mt-14 mb-6 border-t border-[#edd9e1] pt-10 font-sans text-3xl font-semibold">Getting started with Pink Wheel</h2>
        <BlogCards items={guides}/>
      </main>
    </div>
  </div>;
}
