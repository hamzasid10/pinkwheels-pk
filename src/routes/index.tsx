// Temporary read-only verification in Lovable preview. Never merge or publish.
import {createFileRoute} from '@tanstack/react-router'
import {createServerFn} from '@tanstack/react-start'

const verify = createServerFn({method:'GET'}).handler(async () => {
  const key = process.env['PW_SUPABASE_SECRET_KEY']?.trim()
  if (!key?.startsWith('sb_secret_')) return 'Server credential unavailable'
  const base='https://vdvigmaqvjtxvtttldwf.supabase.co'
  const options={headers:{apikey:key},redirect:'error' as const,signal:AbortSignal.timeout(12000)}
  try {
    const bucket=await fetch(base+'/storage/v1/bucket/driver-docs',options)
    if(!bucket.ok) return 'Storage check HTTP '+bucket.status
    const data=await bucket.json() as {public:boolean,file_size_limit:number}
    if(data.public!==false || data.file_size_limit!==10485760) return 'Check storage configuration'
    const fares=await fetch(base+'/rest/v1/fare_settings?select=vehicle',options)
    if(!fares.ok) return 'Database check HTTP '+fares.status
    const records=await fares.json() as Array<{vehicle:string}>
    if(!['car','scooty','bike'].every(v=>records.some(row=>row.vehicle===v))) return 'Check fare settings'
    return 'PASS - private storage and all three vehicle fares verified'
  } catch {return 'Connection check incomplete'}
})
export const Route=createFileRoute('/')({loader:()=>verify(),component:Report})
function Report(){
  const status=Route.useLoaderData()
  return <main style={{padding:32}}><h1>Pink Wheel migration check</h1><p>{status}</p></main>
}
