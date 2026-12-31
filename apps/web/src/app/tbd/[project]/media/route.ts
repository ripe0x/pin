import {isAddress,isHex,createPublicClient,http} from "viem"
import {sepolia} from "viem/chains"
import {imageChallenge} from "@/lib/tbd-media"
import {PinataProvider} from "@/lib/pinning/pinata"
import {loadCampaign,type Props} from "../campaign"
export async function POST(req:Request,{params}:Props){
  const key=process.env.TBD_PINATA_JWT
  if(!key)return new Response(null,{status:503})
  const {project}=await params
  if(!isAddress(project)||!Number(req.headers.get("content-length"))||Number(req.headers.get("content-length"))>4200000)return new Response(null,{status:413})
  const data=await req.formData()
  const file=data.get("file"), signature=data.get("signature"), time=Number(data.get("time"))
  if(!(file instanceof File)||!/^image\/(jpeg|png|gif|webp|avif|svg\+xml)$/.test(file.type)||!isHex(signature)||!Number.isSafeInteger(time)||Math.abs(Date.now()-time)>300000)return new Response(null,{status:400})
  const {campaign}=await loadCampaign(project)
  const client=createPublicClient({chain:sepolia,transport:http(process.env.TBD_SEPOLIA_RPC_URL)})
  if(!await client.verifyMessage({address:campaign.address,message:await imageChallenge(project,file,time),signature}))return new Response(null,{status:403})
  const {cid}=await new PinataProvider(key).uploadFile(file,project)
  return Response.json({cid})
}
