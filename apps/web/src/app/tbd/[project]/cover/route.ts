import { loadCampaign,type Props } from "../campaign"
export async function GET(_:Request,{params}:Props){
  const {campaign}=await loadCampaign((await params).project)
  const prefix="data:image/svg+xml;base64,"
  if(!campaign.pending.startsWith(prefix))return new Response(null,{status:404})
  return new Response(Buffer.from(campaign.pending.slice(prefix.length),"base64"),{headers:{
    "Content-Type":"image/svg+xml","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; sandbox","Cache-Control":"public,max-age=300"
  }})
}
