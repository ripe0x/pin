export async function imageChallenge(project:string,file:File,time:number){
  const bytes=await crypto.subtle.digest("SHA-256",await file.arrayBuffer())
  const digest=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("")
  return "Upload this image to IPFS for PND TBD on Sepolia\nCampaign "+project.toLowerCase()+"\nImage "+digest+"\nIssued "+time
}
