import { ArrowUpRight } from "lucide-react";
import { posts, prettyDate } from "./blogData";

export function BlogCards({items}:{items: typeof posts}) {
  return <div className="grid gap-x-6 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
    {items.map(item=><a key={item.slug} href={"/blog/"+item.slug} className="group block min-w-0">
      <div className="overflow-hidden rounded-2xl bg-[#fae9ef]">
        <img src={item.image} loading="lazy" alt={item.alt} className="aspect-[16/10] w-full object-cover motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-105"/>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-[#8f355b]">
        {item.category}{item.date && <time dateTime={item.date} className="text-[#695461]">· {prettyDate(item.date)}</time>}
      </div>
      <div className="mt-2 flex items-start gap-3">
        <span className="flex-1 text-xl leading-tight font-semibold tracking-tight text-[#30232b] group-hover:text-[#96365c]">{item.title}</span>
        <ArrowUpRight size={20} className="shrink-0 text-[#96365c]"/>
      </div>
      <p className="mt-2 text-[15px] leading-relaxed text-[#695461]">{item.description}</p>
    </a>)}
  </div>;
}
export function LatestStories() {
  return <section id="blog" className="pw-wrap border-t border-[#edd9e1]">
    <div className="mb-8 flex flex-wrap items-center justify-between gap-5">
      <h2>Pink Wheel <em>Blog</em></h2>
      <a href="/blog" className="pw-apply">All articles <ArrowUpRight size={18}/></a>
    </div>
    <BlogCards items={posts.slice(0,3)}/>
  </section>;
}
