const html=(content:string)=>new Response('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TBD</title><main style="font:20px system-ui;margin:10vw"><h1>TBD</h1>'+content+'</main></html>',{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none';style-src 'unsafe-inline';form-action 'self';frame-ancestors 'none'"}})
export function GET(req:Request){
  const params=new URL(req.url).searchParams
  const action=params.has("stop")?"stop":"confirm"
  const token=params.get(action)||""
  if(!/^[a-f0-9]{64}$/.test(token))return html("Invalid link.")
  return html('<form method="post" action="/tbd/alerts"><input type="hidden" name="token" value="'+token+'"><input type="hidden" name="action" value="'+action+'"><button style="font:inherit">'+(action==="stop"?"Unsubscribe":"Confirm campaign alerts")+'</button></form>')
}
export async function POST(req:Request){
  const url=process.env.TBD_ALERT_ENDPOINT,secret=process.env.TBD_ALERT_SECRET
  if(!url||!secret)return new Response(null,{status:503})
  const data=await req.formData()
  const action=data.get("action")
  if(action==="subscribe"&&req.headers.get("x-tbd")!=="1")return new Response(null,{status:400})
  const result=await fetch(url,{method:"POST",redirect:"error",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},
    body:JSON.stringify(Object.fromEntries(data)),signal:AbortSignal.timeout(13000)}).catch(()=>null)
  if(action==="subscribe")return new Response(null,{status:result?.ok?204:503})
  return html(result?.ok?action==="stop"?"Unsubscribed.":"Campaign alerts confirmed.":"This link is invalid or expired.")
}
