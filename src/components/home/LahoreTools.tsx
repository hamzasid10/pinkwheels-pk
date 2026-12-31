import { useState } from "react";
import { OpenWheelLogo } from "./OpenWheelLogo";

const site = "https://pinkwheelpk.com";
const rider = {
  slug:"rides-in-lahore", title:"Rides for Women in Lahore | Pink Wheel Commute Calculator",
  description:"Compare private rides, Pink Pool seats and a monthly pick and drop quote in Lahore using your own fares and travel days.",
  heading:"What will your Lahore commute cost?", label:"Rides for women in Lahore",
  intro:"Compare a private car, bike or scooty with a shared seat or a monthly pick and drop quote. Enter what you expect to pay in both directions.",
  fields:["Travel days per month","Outward fare (Rs)","Return fare (Rs)","Extra travel per day (Rs)","Monthly quote (Rs)","Extras on monthly plan (Rs)"],
  defaults:[20,350,400,0,14000,0],
  links:[["book-a-ride","Book a private ride"],["pink-pool","Find a shared seat"],["ladies-pick-and-drop-service-lahore","Compare monthly pick and drop services"],["lahore-campus-pickup","Arrange a campus pickup"]]
};
const driver = {
  slug:"drive-in-lahore",title:"Drive with Pink Wheel in Lahore | Driver Earnings Calculator",
  description:"Estimate money left per hour after fuel and other costs. Plan a driving shift in Lahore and check how women drivers apply to Pink Wheel.",
  heading:"What will you keep from a shift?", label:"Driving in Lahore",
  intro:"Enter your total fares and the distance you drive, including the trip to your first passenger and the journey home. Count waiting time in your shift.",
  fields:["Hours away from home","Fares collected (Rs)","Total distance (km)","Fuel economy (km/litre)","Fuel price (Rs/litre)","Other shift costs (Rs)"],
  defaults:[3,2100,48,12,250,350],
  links:[["become-a-driver","Apply as a woman driver"],["offer-my-route","Offer seats on a regular route"],["driver-pickup-detours","Check how far to detour"],["earn-as-female-driver-pakistan","Understand driving expenses"]]
};
export function toolHead(driving:boolean) {
  const {slug,title,description}=driving?driver:rider;
  const url=site+"/"+slug;
  return {links:[{rel:"canonical",href:url}],meta:[{title},{name:"description",content:description},
    {property:"og:title",content:title},{property:"og:description",content:description},{property:"og:url",content:url}],
    scripts:[{type:"application/ld+json",children:JSON.stringify({"@context":"https://schema.org","@type":"WebPage",name:title,url,description,
    isPartOf:{"@id":site+"/#website"},about:{"@id":site+"/#rides"},breadcrumb:{"@type":"BreadcrumbList",itemListElement:[
    {"@type":"ListItem",position:1,name:"Pink Wheel",item:site+"/"},{"@type":"ListItem",position:2,name:title,item:url}]}})}]};
}
const money=(n:number)=>"Rs "+new Intl.NumberFormat("en-PK",{maximumFractionDigits:2}).format(n);
export function calculate(driving:boolean,raw:string[]){
  const values=raw.map(Number);
  const [a,b,c,d,e,f]=values;
  if(raw.length!==6 || a===undefined || b===undefined || c===undefined || d===undefined || e===undefined || f===undefined)return null;
  if(raw.some(x=>!x.trim()) || values.some(x=>!Number.isFinite(x)||x<0||x>100000000)||a<=0||
    (driving?(d<=0||a>24):(!Number.isInteger(a)||a>31)))return null;
  if(driving){
    const fuel=c/d*e, balance=b-fuel-f;
    return [["Fuel",money(fuel)],["Shift balance",money(balance)],["Balance per hour",money(balance/a)]];
  }
  const trips=a*(b+c+d),monthly=e+f;
  return [["Pay per trip",money(trips)],["Monthly plan",money(monthly)],[trips===monthly?"Equal cost":trips<monthly?"Per-trip saving":"Monthly plan saving",money(Math.abs(trips-monthly))]];
}
export function LahoreTool({driving}:{driving:boolean}){
  const data=driving?driver:rider;
  const [raw,setRaw]=useState(data.defaults.map(String));
  const rows=calculate(driving,raw);
  return <div className="min-h-screen bg-[#fffbfc] px-5 pb-16 font-sans text-[#30232b]">
    <header className="mx-auto flex max-w-5xl items-center justify-between py-7">
      <a href="/" aria-label="Pink Wheel home"><OpenWheelLogo className="text-lg"/></a><a href="/blog">All guides →</a>
    </header>
    <main className="mx-auto max-w-3xl">
      <p className="mt-10 text-sm font-semibold uppercase tracking-widest text-[#98315c]">{data.label}</p>
      <h1 className="mt-4 font-sans text-4xl font-semibold tracking-tight sm:text-6xl">{data.heading}</h1>
      <p className="my-6 text-lg leading-relaxed text-[#64525f]">{data.intro}</p>
      <section className="rounded-3xl border border-[#efdce4] bg-white p-5 sm:p-8">
        <h2 className="font-sans text-xl font-semibold">{driving?"Driver earnings calculator":"Monthly commute calculator"}</h2>
        <p className="my-3 text-sm leading-6">The starting numbers are examples. Your entries stay on this page. {driving?"Include fees, parking and a maintenance allowance in other costs.":"Include replacement rides for missed pickups in monthly extras."}</p>
        <div className="grid gap-4 sm:grid-cols-2">{data.fields.map((label,i)=><label className="text-sm font-medium" key={label}>{label}
          <input className="mt-1 block w-full rounded-xl border border-[#dfc8d2] p-3 text-base focus:outline-[#98315c]" type="number" min={!driving&&i===0?1:0} step={!driving&&i===0?1:"any"} inputMode="decimal" value={raw[i]} onChange={ev=>{const v=ev.currentTarget.value;setRaw(prev=>prev.map((old,j)=>i===j?v:old))}}/>
        </label>)}</div>
        <div aria-live="polite" className="my-5 rounded-2xl bg-[#fceaf1] p-5">
          {rows?rows.map(([label,value])=><p key={label} className="flex flex-wrap justify-between gap-2 py-1 last:font-semibold last:text-[#903258]"><span>{label}</span><span>{value}</span></p>):"Complete all fields with non-negative numbers. "+(driving?"Enter up to 24 hours and positive fuel economy.":"Enter 1 to 31 whole travel days.")}
        </div>
        <button className="py-2 font-medium text-[#903258] underline" onClick={()=>setRaw(data.defaults.map(String))}>Reset example</button>
      </section>
      <h2 className="mt-10 font-sans text-2xl font-semibold">{driving?"Plan your last pickup":"Choose a ride for each direction"}</h2>
      <p className="mt-3 leading-7">{driving?"If you finish in Gulberg and need to return to Johar Town, count those extra kilometres even when the car is empty. Fuel cost equals kilometres divided by kilometres per litre, multiplied by your fuel price. Subtract fuel and the costs you entered from fares. The result excludes any unentered expenses and taxes. Earnings vary.":"For a morning class, compare a confirmed Pink Pool seat with a private ride. If your lab ends late, enter a separate private fare for the return. Add the cost of reaching the shared stop. Multiply the daily total by your travel days and compare it with the full monthly plan. Check current fares and driver availability in the app."}</p>
      <h2 className="mt-10 mb-3 font-sans text-2xl font-semibold">{driving?"Getting started as a driver":"Planning your ride"}</h2>
      {data.links.map(([slug,label])=><a className="block border-b border-[#edd9e1] py-4 font-medium text-[#903258]" key={slug} href={"/blog/"+slug}>{label} →</a>)}
      <a className="mt-8 inline-block underline" href={driving?"/rides-in-lahore":"/drive-in-lahore"}>{driving?"Rider commute calculator":"Driver earnings calculator"}</a>
    </main></div>;
}
