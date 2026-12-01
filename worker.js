const VISION_MODEL = "@cf/meta/llama-3.2-11b-vision-instruct";
const WHISPER_MODEL = "@cf/openai/whisper";
const TEXT_MODEL = "@cf/meta/llama-3.1-8b-instruct";
const json = (data, status=200) => new Response(JSON.stringify(data), {status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
export default {
 async fetch(request, env) {
  const url = new URL(request.url);
  if (url.pathname === "/api/health") return json({ok:true,service:"Artifact API",evidence:"PubMed E-utilities",aiBinding:!!env.AI});
  if (url.pathname === "/api/analyze" && request.method === "POST") {
   if (!env.AI) return json({error:"Workers AI binding is not configured."},503);
   try {
    const form = await request.formData();
    const image = form.get("image");
    const userText = String(form.get("text")||"").trim().slice(0,4000);
    const audio = form.get("audio");
    const hasImage = image instanceof File && image.size > 0;
    const hasAudio = audio instanceof File && audio.size > 0;
    if (!userText && !hasAudio) return json({error:"Describe your concern using text or a voice note. A photo is optional."},400);
    if (hasImage && !image.type.startsWith("image/")) return json({error:"The attached file must be an image."},400);
    if (hasImage && image.size > 5*1024*1024) return json({error:"Image must be 5 MB or smaller. You can also submit without a photo."},413);
    if (hasAudio && audio.size > 10*1024*1024) return json({error:"Audio must be 10 MB or smaller. You can also type your description."},413);
    let transcript = "";
    if (hasAudio) {
      const bytes = [...new Uint8Array(await audio.arrayBuffer())];
      const speech = await env.AI.run(WHISPER_MODEL,{audio:bytes});
      transcript = String(speech.text||"").slice(0,4000);
    }
    const description = [userText, transcript ? "Voice note transcript: "+transcript : ""].filter(Boolean).join("\n");
    let visualText = "";
    if (hasImage) {
      const visual = await env.AI.run(VISION_MODEL,{
        messages:[{role:"user",content:[
         {type:"text",text:"Describe only visible, non-diagnostic features of this image. Do not identify a disease or infer a diagnosis. Return a concise description useful for a clinician."},
         {type:"image",image:await toDataUrl(image)}
        ]}]
      });
      visualText = String(visual.response||visual.description||JSON.stringify(visual)).slice(0,2500);
    }
    const queryText = [description, visualText].filter(Boolean).join(" ");
    const query = queryText.replace(/[^a-zA-Z0-9 ]/g," ").split(/\s+/).filter(w=>w.length>3).slice(0,10).join(" ");
    const sources = await pubmedSearch(query);
    const evidence = sources.map((s,i)=>({n:i+1,title:s.title,journal:s.journal,year:s.year,url:s.url}));
    const prompt = "You are Artifact, an evidence-aware health information assistant. This is not a diagnosis. Clearly separate user-reported details, any visible image observations, and published research. If no image was supplied, do not mention image observations. Do not claim PubMed papers are official clinical guidelines. If evidence is weak or irrelevant, say so. Do not invent citations, medicines, doses, or treatment instructions. Ask concise follow-up questions when important details are missing. Give safe general next steps, red flags requiring urgent assessment, and advise consultation with a licensed clinician.\nUser description/transcript: "+description+"\nNon-diagnostic image observations: "+(visualText||"No image supplied.")+"\nRetrieved PubMed records (cite only these by [n]): "+JSON.stringify(evidence)+"\nWrite a clear, cautious response.";
    const generated = await env.AI.run(TEXT_MODEL,{messages:[{role:"user",content:prompt}],max_tokens:700,temperature:0.2});
    return json({answer:String(generated.response||"Evidence-based response unavailable. Please consult a clinician."),sources,notice:"AI-generated information is not a diagnosis. PubMed records are research publications, not necessarily clinical guidelines."});
   } catch(e) { return json({error:"Processing failed: "+String(e.message||e).slice(0,300)},502); }
  }
  if (url.pathname.startsWith("/api/")) return json({error:"API route not found."},404);
  return env.ASSETS.fetch(request);
 }
};
async function toDataUrl(file){const b=new Uint8Array(await file.arrayBuffer());let binary="";for(let i=0;i<b.length;i+=0x8000)binary+=String.fromCharCode(...b.subarray(i,i+0x8000));return "data:"+file.type+";base64,"+btoa(binary)}
async function pubmedSearch(q){
 if(!q.trim())return [];
 const searchUrl="https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=5&sort=relevance&term="+encodeURIComponent(q+"[Title/Abstract]");
 const sr=await fetch(searchUrl,{headers:{"User-Agent":"ArtifactDemo/0.1"}});
 if(!sr.ok)throw new Error("PubMed search is temporarily unavailable");
 const ids=(await sr.json()).esearchresult?.idlist||[];if(!ids.length)return [];
 const sumUrl="https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id="+ids.join(",");
 const data=await (await fetch(sumUrl)).json();
 return ids.map(id=>{const x=data.result?.[id]||{};return {title:x.title||"Untitled record",journal:x.fulljournalname||x.source||"PubMed",year:String(x.pubdate||"").slice(0,4),url:"https://pubmed.ncbi.nlm.nih.gov/"+id+"/"}})
}
