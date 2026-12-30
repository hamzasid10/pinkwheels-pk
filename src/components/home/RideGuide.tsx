import { prettyDate } from "./blogData";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { OpenWheelLogo } from "./OpenWheelLogo";

const articles = [
  {
    "slug": "book-a-ride",
    "title": "How to book your first Pink Wheel ride"
  },
  {
    "slug": "pink-pool",
    "title": "How to find a shared ride with Pink Pool"
  },
  {
    "slug": "offer-my-route",
    "title": "How to offer empty seats on your route"
  },
  {
    "slug": "become-a-driver",
    "title": "How to become a Pink Wheel driver"
  }
];
type Guide = {
  slug: string; category: string; title: string; image: string; alt: string;
  description: string; lead: string; steps: string[][]; tip: string; date?: string; sources?: {label:string;url:string}[];
};

export function guideHead(article: Guide) {
  const url = "https://pinkwheelpk.com/blog/" + article.slug;
  const title = article.title + (article.title.includes("Pink Wheel") ? "" : " | Pink Wheel");
  const image = new URL(article.image, url).href;
  return {
    links: [{ rel: "canonical", href: url }],
    meta: [
      { title }, { name: "description", content: article.description },
      { property: "og:type", content: "article" }, { property: "og:title", content: title },
      { property: "og:description", content: article.description }, { property: "og:url", content: url },
      { property: "og:image", content: image }, { property: "og:image:alt", content: article.alt },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    scripts: [{ type: "application/ld+json", children: JSON.stringify({
      "@context":"https://schema.org", "@type":"BlogPosting", headline:article.title,
      description:article.description, datePublished:article.date, image, mainEntityOfPage:url,
      author:{"@type":"Organization", name:"Pink Wheel", url:"https://pinkwheelpk.com/"},
    }).replace(/</g, "\\u003c") }],
  };
}

export function RideGuide({ article }: { article: Guide }) {
  return <div className="min-h-screen bg-[#fffbfc] font-sans text-[#30232b]">
    <header className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-5 py-6">
      <a href="/" aria-label="Pink Wheel home"><OpenWheelLogo className="text-base sm:text-xl"/></a>
      <a className="flex items-center gap-2 py-3 text-sm font-semibold" href="/blog"><ArrowLeft size={16}/>Blog</a>
    </header>
    <main className="mx-auto max-w-5xl px-5 pt-6 pb-16 sm:pt-12">
      <article>
        <div className="mx-auto max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[.15em] text-[#a83c67]">{article.category} · Pink Wheel{article.date && <time dateTime={article.date}> · {prettyDate(article.date)}</time>}</p>
          <h1 className="mt-4 font-sans text-4xl leading-[1.1] font-semibold tracking-tight sm:text-6xl">{article.title}</h1>
          <p className="mt-5 text-lg leading-relaxed text-[#695461]">{article.lead}</p>
        </div>
        <img alt={article.alt} src={article.image} className="my-9 h-auto w-full rounded-3xl"/>
        <div className="mx-auto max-w-2xl">
          <ol>{article.steps.map(([heading, body], i) =>
            <li key={heading} className="flex gap-4 border-b border-[#edd9e1] py-7 sm:gap-6">
              <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-[#fbe1eb] text-sm font-semibold text-[#91325b]">{i+1}</span>
              <div><h2 className="font-sans text-2xl font-semibold tracking-tight">{heading}</h2>
              <p className="mt-2 leading-7 text-[#594953]">{body}</p></div>
            </li>)}</ol>
          {article.sources?.length ? <div className="mt-6"><strong>Sources</strong>{article.sources.filter(source=>source.url.startsWith("https://")).map(source=><a key={source.url} className="block py-1 underline" href={source.url}>{source.label}</a>)}</div> : null}
          <aside className="my-8 rounded-2xl bg-[#fceaf1] p-6 leading-7"><strong className="mb-1 block text-[#96365c]">Good to know</strong>{article.tip}</aside>
          <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm font-semibold text-[#96365c] underline underline-offset-4"><a href="/safety">Ride safety guidelines</a><a href="/contact">Contact support</a></div>
        </div>
      </article>
      <nav aria-label="Related guides" className="mx-auto mt-14 max-w-2xl">
        <h2 className="mb-4 font-sans text-2xl font-semibold">More Pink Wheel guides</h2>
        {articles.filter(g => g.slug !== article.slug).map(g =>
          <a key={g.slug} href={"/blog/"+g.slug} className="flex items-center justify-between gap-3 border-t border-[#edd9e1] py-5 font-medium hover:text-[#96365c]">{g.title}<ArrowUpRight size={18} className="shrink-0"/></a>)}
        <a className="mt-5 inline-block font-semibold text-[#96365c]" href="/blog">All Pink Wheel articles →</a>
      </nav>
    </main>
  </div>;
}
