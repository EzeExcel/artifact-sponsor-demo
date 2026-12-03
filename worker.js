const VISION_MODEL = "@cf/meta/llama-3.2-11b-vision-instruct";
const WHISPER_MODEL = "@cf/openai/whisper-large-v3-turbo";
const TEXT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const json = (data, status=200) => new Response(JSON.stringify(data), {status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
export default {
 async fetch(request, env) {
  const url = new URL(request.url);
  if (url.pathname === "/api/health") return json({ok:true,service:"Artifact API",evidence:"PubMed E-utilities",aiBinding:!!env.AI});
  if (url.pathname === "/api/facilities" && request.method === "GET") {
  try {
    const params = url.searchParams;
const manualQuery = (params.get("q") || "").trim();

const gpsLat = Number(params.get("lat"));
const gpsLon = Number(params.get("lon"));

let hasGPS = params.has("lat") && params.has("lon")
  && Number.isFinite(gpsLat) && Number.isFinite(gpsLon);

let lat;
let lon;
let locationMethod = "ip";

   const cf = request.cf || {};
if (manualQuery) {
  if (manualQuery.length < 2 || manualQuery.length > 120) {
    return json({ error: "Please enter a valid location." }, 400);
  }

  const geoUrl = new URL("https://geocoding-api.open-meteo.com/v1/search");
geoUrl.searchParams.set("name", manualQuery);
geoUrl.searchParams.set("countryCode", "NG");
geoUrl.searchParams.set("count", "5");
geoUrl.searchParams.set("language", "en");

const geoResponse = await fetch(geoUrl.toString(), {
  headers: {
    "Accept": "application/json"
  },
  signal: AbortSignal.timeout(12000)
});

if (!geoResponse.ok) {
  throw new Error("Location search is temporarily unavailable.");
}

const geoData = await geoResponse.json();
const geoResults = Array.isArray(geoData.results)
  ? geoData.results
  : [];

const matchedLocation = geoResults.find(
  place => String(place.country_code || "").toUpperCase() === "NG"
);

if (!matchedLocation) {
  return json({
    error: "We could not find that location in Nigeria. Try adding its state."
  }, 404);
}

lat = Number(matchedLocation.latitude);
lon = Number(matchedLocation.longitude);
locationMethod = "manual";

} else if (hasGPS) {
  lat = gpsLat;
  lon = gpsLon;
  locationMethod = "gps";

} else {
  lat = Number(cf.latitude);
  lon = Number(cf.longitude);

  if (cf.country !== "NG") {
    return json({
      error: "Automatic Nigerian location detection is unavailable. Please use GPS or enter your location manually."
    }, 400);
  }
}

if (
  !Number.isFinite(lat) ||
  !Number.isFinite(lon) ||
  lat < 4 || lat > 14.5 ||
  lon < 2 || lon > 15.5
) {
  return json({
    error: "We could not establish a valid location in Nigeria. Please check your location."
  }, 400);
} 

    const radius = 15000;

    const overpassQuery = `
      [out:json][timeout:20];
      (
        nwr(around:${radius},${lat},${lon})["amenity"~"^(hospital|clinic|doctors)$"];
        nwr(around:${radius},${lat},${lon})["healthcare"~"^(hospital|clinic|centre|health_centre|health_post|doctor)$"];
      );
      out center tags;
    `;

    const response = await fetch(
      "https://ovp.dresel.systems/api-af/interpreter",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "ArtifactHealth/1.0"
        },
        body: "data=" + encodeURIComponent(overpassQuery),
        signal: AbortSignal.timeout(25000)
      }
    );

    if (!response.ok) {
      throw new Error("Facility search service is temporarily unavailable.");
    }

    const data = await response.json();

    function distanceKm(a, b, c, d) {
      const rad = value => value * Math.PI / 180;
      const x = rad(c - a);
      const y = rad(d - b);
      const h =
        Math.sin(x / 2) ** 2 +
        Math.cos(rad(a)) * Math.cos(rad(c)) *
        Math.sin(y / 2) ** 2;

      return 6371 * 2 * Math.atan2(
        Math.sqrt(h),
        Math.sqrt(1 - h)
      );
    }

    function classify(tags) {
      const name = String(tags.name || "").toLowerCase();

      if (
        /teaching hospital|federal medical centre|federal medical center|university hospital|national hospital/.test(name)
      ) {
        return "tertiary";
      }

      if (
        tags.amenity === "hospital" ||
        tags.healthcare === "hospital"
      ) {
        return "secondary";
      }

      if (
        ["clinic", "centre", "health_centre", "health_post", "doctor"].includes(tags.healthcare) ||
        ["clinic", "doctors"].includes(tags.amenity)
      ) {
        return "primary";
      }

      return "unclassified";
    }

    const facilities = (data.elements || [])
      .map(element => {
        const tags = element.tags || {};
        const point = element.center || element;

        if (
          !tags.name ||
          !Number.isFinite(point.lat) ||
          !Number.isFinite(point.lon)
        ) {
          return null;
        }

        const distance = distanceKm(
          lat, lon, point.lat, point.lon
        );

        return {
          id: element.type + "/" + element.id,
          name: tags.name,
          level: classify(tags),
          distanceKm: Number(distance.toFixed(2)),
          latitude: point.lat,
          longitude: point.lon,
          address: [
            tags["addr:street"],
            tags["addr:city"] || tags["addr:suburb"],
            tags["addr:state"]
          ].filter(Boolean).join(", "),
          phone: tags.phone || tags["contact:phone"] || null,
          website: tags.website || tags["contact:website"] || null,
          mapUrl: `https://www.openstreetmap.org/${element.type}/${element.id}`,
          verification: "Mapped facility. Current operating status and services have not been independently verified."
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 50);

    return json({
      success: true,
      location: {
        latitude: lat,
        longitude: lon,
      method: locationMethod,
        city: cf.city || null,
        state: cf.region || null
      },
      radiusKm: radius / 1000,
      count: facilities.length,
      source: "OpenStreetMap contributors",
      facilities
    });

  } catch (error) {
    return json({
      error: "Nearby facility search failed: " +
        String(error.message || error).slice(0, 200)
    }, 502);
  }
  }
  if (url.pathname === "/api/analyze" && request.method === "POST") { 
      const authHeader = request.headers.get("Authorization") || "";

   if (!authHeader.startsWith("Bearer ")) {
    return json({error:"Authentication required. Please log in."},401);
   }

   const accessToken = authHeader.slice(7);

   const authResponse = await fetch(
    "https://tkgppjrhuhhjlteojkvh.supabase.co/auth/v1/user",
    {
     headers: {
      "apikey": "sb_publishable_7Uvvt2kM44yEmt8Q9LMlvA_lEfkmTrJ",
      "Authorization": `Bearer ${accessToken}`
     }
    }
   );

   if (!authResponse.ok) {
    return json({error:"Your session is invalid or expired. Please log in again."},401);
   }
   if (!env.AI) return json({error:"Workers AI binding is not configured."},503);
   try {
    const form = await request.formData();
    const image = form.get("image");
    const userText = String(form.get("text")||"").trim().slice(0,4000);
    const audio = form.get("audio"); 
        const requestedSpeechLanguage = String(
  form.get("speechLanguage") || form.get("language") || "auto"
);
const speechLanguage = ["auto","en","ha","ig","yo","fr"].includes(requestedSpeechLanguage)
  ? requestedSpeechLanguage
  : "auto";

const requestedResponseLanguage = String(form.get("responseLanguage") || "en");
const responseLanguageCode = ["auto","en","ha","ig","yo","fr"].includes(requestedResponseLanguage)
  ? requestedResponseLanguage
  : "en";
    const hasImage = image instanceof File && image.size > 0;
    const hasAudio = audio instanceof File && audio.size > 0;
    if (!userText && !hasAudio) return json({error:"Describe your concern using text or a voice note. A photo is optional."},400);
    if (hasImage && !image.type.startsWith("image/")) return json({error:"The attached file must be an image."},400);
    if (hasImage && image.size > 5*1024*1024) return json({error:"Image must be 5 MB or smaller. You can also submit without a photo."},413);
    if (hasAudio && audio.size > 10*1024*1024) return json({error:"Audio must be 10 MB or smaller. You can also type your description."},413);
    let transcript = "";
    if (hasAudio) {
      const audioBytes = new Uint8Array(await audio.arrayBuffer());
let binary = "";

for (let i = 0; i < audioBytes.length; i += 0x8000) {
  binary += String.fromCharCode(...audioBytes.subarray(i, i + 0x8000));
}

const audioBase64 = btoa(binary);

const speech = await env.AI.run(
  WHISPER_MODEL,
  speechLanguage === "auto"
    ? {audio:audioBase64}
    : {audio:audioBase64,language:speechLanguage}
);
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
    
const queryText = description || visualText;
const stopWords = new Set(["since","from","with","have","been","that","this","when","what","your","into","about","there","their","then","also","very","just","does","down","after","before","today","morning"]);
const terms = [...new Set(queryText.toLowerCase().replace(/[^a-z0-9 ]/g," ").split(/\s+/).filter(w=>w.length>3&&!stopWords.has(w)))].slice(0,4);
const query = terms.join(" ");
let sources = [];
let pubmedUnavailable = false;

try {
  sources = await pubmedSearch(query);
} catch (error) {
  pubmedUnavailable = true;
  sources = [];
                           }
const evidence = sources.map((s,i)=>({n:i+1,title:s.title,journal:s.journal,year:s.year,url:s.url}));


    const languageNames = {
  en: "English",
  ha: "Hausa",
  ig: "Igbo",
  yo: "Yoruba",
  fr: "French"
};

const responseLanguage = responseLanguageCode === "auto"
  ? "the same language used by the user"
  : languageNames[responseLanguageCode];


const prompt = `
IMPORTANT COMMUNICATION RULES:
1. Respond entirely in ${responseLanguage}. Do not switch to English unless English is the selected language.
2. Introduce medical terms only after the plain-language explanation. Put each medical term in brackets and immediately explain what it means.
3. Use short sentences, clear headings and practical examples where helpful.
4. Never use complicated medical language without explaining it.
5. Clearly distinguish what the user reported, what an image visibly shows, and what research says.
6. Do not diagnose or claim certainty about the cause of symptoms.
7. Explain safe next steps and warning signs that require urgent medical attention.
8. Ask short follow-up questions when important information is missing.
9. Never invent medicines, doses, research citations or treatment instructions.
10. If no image was supplied, do not mention image observations.
11. PubMed records are research publications, not automatically official clinical guidelines. Cite only relevant records using [1], [2], etc. If records are irrelevant, say so.

Use this response structure:
- Use Markdown level-two headings (##) for section titles.
- Write every heading and every section entirely in ${responseLanguage}.
- Translate all section titles naturally into the selected language.
- Begin with a short overview section (2–3 sentences) giving the main takeaway. Give it a natural equivalent of "At a glance" in the selected language.
- Keep the overview factual, calm and easy to understand. Do not introduce conclusions that are not supported by the information provided.
- Follow the overview with these topics where relevant:
  1. What the concern may mean, explained in plain language.
  2. Medical terms explained, only where useful.
  3. Safe next steps.
  4. When urgent medical care is needed.
  5. Questions that would help clarify the concern.
  6. Relevant research, only when genuinely relevant.
- Keep each section's content directly below its heading.
- Use short paragraphs and bullet points where helpful.
- Do not translate the user's original description into a different language unless necessary for understanding.

User description/transcript: ${description}
Visible image observations: ${visualText || "No image supplied."}
PubMed research status: ${pubmedUnavailable ? "Temporarily unavailable. Do not invent or cite research records." : JSON.stringify(evidence)}
Be calm, respectful, reassuring without giving false reassurance, and easy to understand.
`;


const generated = await env.AI.run(TEXT_MODEL, {
  messages: [
    {
      role: "system",
      content: "You are Artifact, a careful health-information assistant. Follow the user's language and safety instructions. Never diagnose or invent medical facts."
    },
    { role: "user", content: prompt }
  ],
  max_completion_tokens: 1400,
  chat_template_kwargs: { enable_thinking: false },
  temperature: 0.2
});

const messageContent = generated?.choices?.[0]?.message?.content;
const answerCandidate =
  typeof messageContent === "string"
    ? messageContent
    : Array.isArray(messageContent)
      ? messageContent.map(part => typeof part === "string" ? part : part?.text || "").join("\n")
      : generated?.response || generated?.output_text || "";

const answer = String(answerCandidate).trim();
if (!answer) {
  throw new Error("The AI model returned an empty response. Please try again.");
}

return json({
  answer,
  sources,
  notice: "AI-generated information is not a diagnosis. PubMed records are research publications, not necessarily clinical guidelines."
});

   } catch(e) { return json({error:"Processing failed: "+String(e.message||e).slice(0,300)},502); }
  }
  if (url.pathname.startsWith("/api/")) return json({error:"API route not found."},404);
  return env.ASSETS.fetch(request);
 }
};
async function toDataUrl(file){const b=new Uint8Array(await file.arrayBuffer());let binary="";for(let i=0;i<b.length;i+=0x8000)binary+=String.fromCharCode(...b.subarray(i,i+0x8000));return "data:"+file.type+";base64,"+btoa(binary)}
 async function pubmedSearch(q){
if(!q.trim()) return [];
  const searchTerms = q.trim().split(/\s+/).filter(Boolean);
  const term = searchTerms
    .map(word => word + "[Title/Abstract]")
    .join(" OR ");

  const searchUrl = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=5&sort=relevance&term=" + encodeURIComponent("(" + term + ")");

  const sr = await fetch(searchUrl);
  if(!sr.ok) throw new Error("PubMed search is temporarily unavailable");

  const ids = (await sr.json()).esearchresult?.idlist || [];
  if(!ids.length) return [];

  const sumUrl = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=" + ids.join(",");
  const response = await fetch(sumUrl);

  if(!response.ok) throw new Error("PubMed records could not be retrieved");

  const data = await response.json();

  return ids.map(id => {
    const x = data.result?.[id] || {};
    return {
      title: x.title || "Untitled record",
      journal: x.fulljournalname || x.source || "PubMed",
      year: String(x.pubdate || "").slice(0,4),
      url: "https://pubmed.ncbi.nlm.nih.gov/" + id + "/"
    };
  });
 }
