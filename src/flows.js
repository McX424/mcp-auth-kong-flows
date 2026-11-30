const FLOWS = {
1: {
  title: "Flow 1 · Kong as MCP pass-through",
  sub: "User-delegated access to Confluence, Splunk, Rally. Entra is used only at sign-in; the token the AI tool sends is issued by the vendor.",
  zones: [
    {name:"User device", lanes:["user","tool"], c:"dev"},
    {name:"Bank-controlled", lanes:["kong","entra"], c:"bank"},
    {name:"Vendor SaaS (Atlassian / Splunk / Rally)", lanes:["vas","vmcp"], c:"vendor"},
  ],
  lanes: [
    {id:"user", t:"User + browser", s:"front channel"},
    {id:"tool", t:"AI tool", s:"Cursor / Claude"},
    {id:"kong", t:"Kong MCP gateway", s:"pass-through"},
    {id:"entra", t:"Entra ID", s:"corporate IdP (SSO)"},
    {id:"vas", t:"Vendor auth server", s:"issues vendor tokens"},
    {id:"vmcp", t:"Vendor MCP server", s:"validates own token"},
  ],
  rows: [
    {n:1, from:"tool", to:"kong", k:"mcp", l:"MCP JSON-RPC over HTTPS (no token)"},
    {n:1, from:"kong", to:"vmcp", k:"mcp", l:"HTTPS proxy, request forwarded"},
    {n:1, from:"vmcp", to:"tool", k:"mcp", r:1, via:"kong", l:"HTTP 401 + WWW-Authenticate (resource metadata → vendor auth server)"},
    {n:2, from:"tool", to:"user", k:"local", l:"open system browser", r:0},
    {n:2, from:"user", to:"vas", k:"front", l:"GET /authorize (auth code + PKCE code_challenge)"},
    {n:3, from:"vas", to:"entra", k:"front", l:"HTTP 302 via browser → SAML / OIDC SSO request"},
    {n:3, from:"user", to:"entra", k:"front", l:"sign-in · MFA · Conditional Access"},
    {n:4, from:"entra", to:"vas", k:"front", r:1, l:"SAML assertion / OIDC id_token (POST via browser)"},
    {n:4, from:"vas", to:"user", k:"front", l:"vendor consent screen (scopes)"},
    {n:5, from:"vas", to:"tool", k:"front", r:1, l:"HTTP 302 → localhost callback ?code=…"},
    {n:5, from:"tool", to:"vas", k:"back", via:"kong", l:"POST /token grant_type=authorization_code + code_verifier"},
    {n:5, from:"vas", to:"tool", k:"back", r:1, via:"kong", l:"vendor access token + refresh token"},
    {n:6, from:"tool", to:"kong", k:"mcp", l:"MCP JSON-RPC tools/call over HTTPS + Bearer vendor token"},
    {n:7, lane:"kong", k:"local", l:"local policy: tool allowlist (OPA) · rate limit · audit · no token validation"},
    {n:7, from:"kong", to:"vmcp", k:"mcp", l:"HTTPS proxy, Bearer token forwarded unchanged"},
    {n:8, lane:"vmcp", k:"local", left:1, l:"validate own token · apply user's permissions"},
    {n:8, from:"vmcp", to:"tool", k:"mcp", r:1, via:"kong", l:"tools/call result (JSON-RPC response)"},
  ],
  steps: [
    "AI tool calls /mcp/<vendor> on Kong; gets 401 pointing to the vendor auth server.",
    "Auth code + PKCE: browser opens the vendor's /authorize.",
    "Vendor redirects to Entra for SSO; MFA and Conditional Access apply.",
    "Entra returns the assertion to the vendor; user consents.",
    "Code returns to the tool's callback; tool redeems it with the PKCE verifier via Kong.",
    "Tool calls MCP through Kong with the vendor Bearer token.",
    "Kong checks policy only (allowlist, rate limit, audit, egress) and forwards.",
    "Vendor MCP validates its own token and applies the user's permissions.",
  ],
  note: "Entra is involved only at sign-in. The token the agent uses is vendor-issued.",
  controls: ["Vendor OAuth app allowlist + scopes","One OAuth client per tool","Egress only via Kong","MCP tool allowlist","Entra CA at sign-in","Short vendor refresh-token policy"],
},
2: {
  title: "Flow 2 · Kong as broker to Databricks",
  noFront: true,
  sub: "Autonomous agent on AWS. No secrets: AWS workload identity federation (WIF) to Entra, then Kong exchanges for a Databricks token.",
  zones: [
    {name:"AWS (EKS)", lanes:["pod","eks"], c:"dev"},
    {name:"Bank-controlled", lanes:["entra","kong"], c:"bank"},
    {name:"Databricks", lanes:["dbt","dbm"], c:"vendor"},
  ],
  lanes: [
    {id:"pod", t:"Agent workload", s:"EKS pod"},
    {id:"eks", t:"EKS OIDC issuer", s:"signs SA tokens"},
    {id:"entra", t:"Entra ID", s:"app / Agent ID + fed. credential"},
    {id:"kong", t:"Kong MCP gateway", s:"OIDC plugin + exchange"},
    {id:"dbt", t:"Databricks token API", s:"/oidc/v1/token + fed. policy"},
    {id:"dbm", t:"Databricks MCP", s:"managed MCP + Unity Catalog"},
  ],
  rows: [
    {n:1, from:"eks", to:"pod", k:"local", l:"file read: projected SA token (signed by EKS issuer)"},
    {n:2, from:"pod", to:"entra", k:"back", l:"POST /oauth2/v2.0/token client_credentials + client_assertion (JWT bearer)"},
    {n:3, from:"entra", to:"eks", k:"back", l:"GET OIDC discovery + JWKS (signature keys)"},
    {n:3, lane:"entra", k:"local", l:"match federated credential: exact iss / sub / aud"},
    {n:4, from:"entra", to:"pod", k:"back", r:1, l:"app-only access token · aud=api://kong-mcp · roles · short lifetime"},
    {n:5, from:"pod", to:"kong", k:"mcp", l:"MCP JSON-RPC tools/call over HTTPS + Bearer Entra token"},
    {n:6, lane:"kong", k:"local", l:"local JWT validation (no network call; JWKS cached): iss · aud · exp · roles"},
    {n:6, lane:"kong", k:"local", l:"tool policy · rate limit · audit log (agent oid)"},
    {n:7, from:"kong", to:"entra", k:"back", l:"Kong's own token: POST /oauth2/v2.0/token (Kong's WIF / cert, cached)"},
    {n:7, from:"kong", to:"dbt", k:"back", l:"POST /oidc/v1/token grant_type=…:token-exchange (RFC 8693)"},
    {n:7, lane:"dbt", k:"local", left:1, l:"federation policy: exact iss / aud / sub (Kong only)"},
    {n:8, from:"dbt", to:"kong", k:"back", r:1, l:"short-lived Databricks OAuth token (agent-class SP)"},
    {n:9, from:"kong", to:"dbm", k:"mcp", l:"MCP JSON-RPC tools/call + Bearer Databricks token"},
    {n:9, lane:"dbm", k:"local", left:1, l:"Unity Catalog least-privilege grants for the SP"},
    {n:9, from:"dbm", to:"pod", k:"mcp", r:1, via:"kong", l:"tools/call result (JSON-RPC response)"},
  ],
  steps: [
    "Pod reads its projected SA token: iss = EKS OIDC URL, sub = system:serviceaccount:ns:sa, aud = api://AzureADTokenExchange.",
    "Workload asks Entra for a token: client_credentials with the AWS JWT as client_assertion (Agent ID: blueprint exchange via fmi_path, then agent identity redeems).",
    "Entra verifies the signature via AWS JWKS and exact iss/sub/aud match.",
    "Entra issues an app-only token for Kong (aud = api://kong-mcp, roles, short lifetime).",
    "Agent calls Kong with the Entra Bearer token.",
    "Kong validates the JWT locally, applies tool policy, logs the agent oid.",
    "Kong exchanges its own Entra token at Databricks /oidc/v1/token (RFC 8693) for the agent-class SP.",
    "Databricks returns a short-lived token for that service principal.",
    "Kong calls Databricks managed MCP; Unity Catalog grants apply; result returns.",
  ],
  note: "Agents only ever hold a Kong-audience token. Only Kong can obtain a Databricks token.",
  controls: ["No secrets (WIF)","Agents get Kong-audience tokens only","Fed. policy trusts only Kong's token","PrivateLink / IP access lists","One SP per agent class, no PATs","CA for workload identities","Audit: Kong + Databricks + Entra"],
}};

const THEMES = {
 dark: {bg:"#0A0F1C", panel:"#111A2E", panelB:"#1E2A44", text:"#EEF2FA", sub:"#9AA7BF", faint:"#5B6884", lane:"#2A3756",
   zone:{dev:"rgba(120,140,255,0.07)", bank:"rgba(56,189,248,0.08)", vendor:"rgba(251,146,60,0.07)"},
   zoneInk:{dev:"#A5B4FC", bank:"#7DD3FC", vendor:"#FDBA74"},
   k:{front:"#F59E0B", back:"#60A5FA", mcp:"#34D399", local:"#A3AEC4"}, labelBg:"#0A0F1C", chip:"#16213A"},
 light: {bg:"#FFFFFF", panel:"#F5F7FB", panelB:"#DCE2EE", text:"#0F172A", sub:"#4B5568", faint:"#8A94A8", lane:"#CBD3E1",
   zone:{dev:"rgba(99,102,241,0.06)", bank:"rgba(14,165,233,0.07)", vendor:"rgba(249,115,22,0.06)"},
   zoneInk:{dev:"#4F46E5", bank:"#0369A1", vendor:"#C2410C"},
   k:{front:"#D97706", back:"#2563EB", mcp:"#059669", local:"#64748B"}, labelBg:"#FFFFFF", chip:"#EEF2F8"},
};
const KLABEL = {front:"Front-channel · browser redirect", back:"Back-channel · token / key call", mcp:"Back-channel · MCP API call (HTTPS)", local:"Local step · no network call"};

const NS="http://www.w3.org/2000/svg";
function el(tag, attrs, parent, text){const e=document.createElementNS(NS,tag);for(const k in attrs)e.setAttribute(k,attrs[k]);if(text!=null)e.textContent=text;if(parent)parent.appendChild(e);return e;}
function tw(svg, s, size, weight, mono){const t=el("text",{x:-9999,y:-9999,"font-size":size,"font-weight":weight||400,"font-family":mono?"IBM Plex Mono":"IBM Plex Sans"},svg,s);const w=t.getComputedTextLength();t.remove();return w;}
function wrap(svg, s, size, maxW, weight){const words=s.split(" ");const lines=[];let cur="";for(const w of words){const t=cur?cur+" "+w:w;if(tw(svg,t,size,weight)>maxW&&cur){lines.push(cur);cur=w;}else cur=t;}if(cur)lines.push(cur);return lines;}

function render(flowId, themeName){
  const F=FLOWS[flowId], T=THEMES[themeName];
  document.body.style.background=T.bg;
  const svg=el("svg",{xmlns:NS,width:1920,height:1080,viewBox:"0 0 1920 1080","font-family":"IBM Plex Sans"},document.body);
  el("rect",{x:0,y:0,width:1920,height:1080,fill:T.bg},svg);
  const defs=el("defs",{},svg);
  for(const k in T.k){
    const m=el("marker",{id:"a-"+k,viewBox:"0 0 10 10",refX:9,refY:5,markerWidth:7,markerHeight:7,orient:"auto-start-reverse"},defs);
    el("path",{d:"M0,0 L10,5 L0,10 z",fill:T.k[k]},m);
    const m2=el("marker",{id:"r-"+k,viewBox:"0 0 10 10",refX:9,refY:5,markerWidth:8,markerHeight:8,orient:"auto-start-reverse"},defs);
    el("path",{d:"M1,1 L9,5 L1,9",fill:"none",stroke:T.k[k],"stroke-width":1.8},m2);
  }
  // title
  el("text",{x:60,y:66,"font-size":40,"font-weight":600,fill:T.text},svg,F.title);
  el("text",{x:60,y:104,"font-size":20,fill:T.sub},svg,F.sub);
  // geometry
  const LX0=110, LX1=1390, lanes=F.lanes, n=lanes.length, sp=(LX1-LX0)/n;
  const cx={}; lanes.forEach((L,i)=>cx[L.id]=LX0+sp*(i+0.5));
  const ZT=132, HB=160, HH=70, R0=262, RB=930;
  // zones
  for(const z of F.zones){
    const xs=z.lanes.map(id=>cx[id]); const x0=Math.min(...xs)-sp/2+6, x1=Math.max(...xs)+sp/2-6;
    el("rect",{x:x0,y:ZT,width:x1-x0,height:RB-ZT+6,rx:16,fill:T.zone[z.c],stroke:T.zoneInk[z.c],"stroke-opacity":0.35,"stroke-dasharray":"4 6"},svg);
    el("text",{x:x0+14,y:ZT+20,"font-size":13,"font-weight":600,"letter-spacing":"0.08em",fill:T.zoneInk[z.c]},svg,z.name.toUpperCase());
  }
  // lane lines + headers
  lanes.forEach(L=>{
    const z=F.zones.find(z=>z.lanes.includes(L.id));
    el("line",{x1:cx[L.id],y1:HB+HH,x2:cx[L.id],y2:RB,stroke:T.lane,"stroke-width":2,"stroke-dasharray":"2 6"},svg);
    const w=sp-28;
    el("rect",{x:cx[L.id]-w/2,y:HB,width:w,height:HH,rx:12,fill:T.panel,stroke:T.zoneInk[z.c],"stroke-width":1.6},svg);
    let f1=18; while(f1>13 && tw(svg,L.t,f1,600)>w-16) f1-=0.5;
    let f2=14; while(f2>11 && tw(svg,L.s,f2)>w-14) f2-=0.5;
    el("text",{x:cx[L.id],y:HB+30,"text-anchor":"middle","font-size":f1,"font-weight":600,fill:T.text},svg,L.t);
    el("text",{x:cx[L.id],y:HB+53,"text-anchor":"middle","font-size":f2,fill:T.sub},svg,L.s);
  });
  // rows
  const rh=(RB-R0)/F.rows.length; let lastN=0;
  F.rows.forEach((r,i)=>{
    const y=R0+rh*i+rh*0.68; const col=T.k[r.k];
    if(r.n!==lastN){ lastN=r.n;
      if(i>0) el("line",{x1:40,y1:R0+rh*i-1,x2:LX1,y2:R0+rh*i-1,stroke:T.lane,"stroke-opacity":0.5},svg);
      el("circle",{cx:62,cy:y-6,r:15,fill:T.text},svg);
      el("text",{x:62,y:y-1,"text-anchor":"middle","font-size":15,"font-weight":600,fill:T.bg},svg,String(r.n));
    }
    if(r.lane){ // local pill
      const x=cx[r.lane]; const w=tw(svg,r.l,14,500)+40; const x0=r.left? x+14-w : x-14;
      el("rect",{x:x0,y:y-21,width:w,height:28,rx:14,fill:T.chip,stroke:col,"stroke-width":1.5,"stroke-dasharray":"2 4"},svg);
      el("circle",{cx:x,cy:y-7,r:4,fill:col},svg);
      el("text",{x:x0+(r.left?16:26),y:y-2,"font-size":14,"font-weight":500,fill:T.text},svg,r.l);
      return;
    }
    const x1=cx[r.from], x2=cx[r.to], dir=Math.sign(x2-x1);
    const ay=y+2;
    const attrs={x1:x1+dir*6,y1:ay,x2:x2-dir*8,y2:ay,stroke:col,"stroke-width":r.r?1.8:2.8,"marker-end":`url(#${r.r?"r-":"a-"}${r.k})`};
    if(r.k==="front") attrs["stroke-dasharray"]="9 6";
    if(r.k==="local") attrs["stroke-dasharray"]="2 5";
    if(r.r && r.k!=="front" && r.k!=="local") attrs["stroke-dasharray"]="12 5";
    el("line",attrs,svg);
    el("circle",{cx:x1,cy:ay,r:4,fill:col},svg);
    if(r.via){ const vx=cx[r.via]; el("rect",{x:vx-6,y:ay-6,width:12,height:12,transform:`rotate(45 ${vx} ${ay})`,fill:T.bg,stroke:col,"stroke-width":2},svg); }
    const lab=(r.r?"↩ ":"")+r.l+(r.via?"  (via Kong)":"");
    const w=tw(svg,lab,14,500); let mx=(x1+x2)/2; mx=Math.max(LX0-30+w/2,Math.min(1420-w/2,mx));
    el("rect",{x:mx-w/2-6,y:ay-25,width:w+12,height:20,rx:4,fill:T.labelBg,"fill-opacity":0.92},svg);
    el("text",{x:mx,y:ay-10,"text-anchor":"middle","font-size":14,"font-weight":500,fill:T.text},svg,lab);
  });
  // right panel
  const PX=1440, PW=440, PY=132;
  el("rect",{x:PX,y:PY,width:PW,height:RB-PY+6,rx:16,fill:T.panel,stroke:T.panelB},svg);
  el("text",{x:PX+24,y:PY+36,"font-size":14,"font-weight":600,"letter-spacing":"0.08em",fill:T.sub},svg,"STEPS");
  let yy=PY+70; const fs=F.steps.length>8?16:18, lh=fs+6;
  F.steps.forEach((s,i)=>{
    el("circle",{cx:PX+36,cy:yy-5,r:12,fill:T.text},svg);
    el("text",{x:PX+36,y:yy,"text-anchor":"middle","font-size":13,"font-weight":600,fill:T.bg},svg,String(i+1));
    const lines=wrap(svg,s,fs,PW-90);
    lines.forEach((ln,j)=>el("text",{x:PX+60,y:yy+j*lh,"font-size":fs,fill:T.text},svg,ln));
    yy+=lines.length*lh+12;
  });
  // note
  const nl=wrap(svg,F.note,15,PW-60,600);
  const ny=RB-16-nl.length*20-10;
  el("rect",{x:PX+16,y:ny-8,width:PW-32,height:nl.length*20+24,rx:10,fill:"none",stroke:T.k.front,"stroke-width":1.5},svg);
  nl.forEach((ln,j)=>el("text",{x:PX+30,y:ny+14+j*20,"font-size":15,"font-weight":600,fill:T.text},svg,ln));
  // legend
  let lx=60; const ly=972;
  el("text",{x:lx,y:ly+5,"font-size":13,"font-weight":600,"letter-spacing":"0.08em",fill:T.sub},svg,"CALL TYPE");
  lx+=100;
  for(const k of ["front","back","mcp","local"]){
    const a={x1:lx,y1:ly,x2:lx+46,y2:ly,stroke:T.k[k],"stroke-width":2.8,"marker-end":`url(#a-${k})`};
    if(k==="front")a["stroke-dasharray"]="9 6"; if(k==="local")a["stroke-dasharray"]="2 5";
    el("line",a,svg); lx+=58;
    const kl=(k==="front"&&F.noFront)?"Front-channel · none here (all server-to-server)":KLABEL[k]; el("text",{x:lx,y:ly+5,"font-size":15,fill:T.text},svg,kl); lx+=tw(svg,kl,15)+30;
  }
  el("line",{x1:lx,y1:ly,x2:lx+46,y2:ly,stroke:T.sub,"stroke-width":1.8,"stroke-dasharray":"12 5","marker-end":"url(#r-local)"},svg); lx+=58;
  el("text",{x:lx,y:ly+5,"font-size":15,fill:T.text},svg,"↩ response"); lx+=110;
  el("rect",{x:lx,y:ly-6,width:12,height:12,transform:`rotate(45 ${lx+6} ${ly})`,fill:T.bg,stroke:T.sub,"stroke-width":2},svg); lx+=24;
  el("text",{x:lx,y:ly+5,"font-size":15,fill:T.text},svg,"passes through Kong");
  // controls
  let cxp=60; const cy=1032;
  el("text",{x:cxp,y:cy+5,"font-size":13,"font-weight":600,"letter-spacing":"0.08em",fill:T.sub},svg,"KEY CONTROLS");
  cxp+=130;
  for(const c of F.controls){ const w=tw(svg,c,15,500)+28;
    el("rect",{x:cxp,y:cy-16,width:w,height:32,rx:16,fill:T.chip,stroke:T.panelB},svg);
    el("text",{x:cxp+14,y:cy+5,"font-size":15,"font-weight":500,fill:T.text},svg,c); cxp+=w+10; }
}

function overview(themeName){
  const T=THEMES[themeName]; document.body.style.background=T.bg;
  const svg=el("svg",{xmlns:NS,width:1920,height:1080,viewBox:"0 0 1920 1080","font-family":"IBM Plex Sans"},document.body);
  el("rect",{x:0,y:0,width:1920,height:1080,fill:T.bg},svg);
  const defs=el("defs",{},svg);
  for(const k in T.k){const m=el("marker",{id:"a-"+k,viewBox:"0 0 10 10",refX:9,refY:5,markerWidth:7,markerHeight:7,orient:"auto"},defs);el("path",{d:"M0,0 L10,5 L0,10 z",fill:T.k[k]},m);}
  el("text",{x:60,y:66,"font-size":40,"font-weight":600,fill:T.text},svg,"MCP auth through Kong: two typical flows");
  el("text",{x:60,y:104,"font-size":20,fill:T.sub},svg,"Users: Kong passes the vendor's own token through. Workloads: Kong validates Entra and brokers a Databricks token. No agent ever holds a Databricks credential.");
  const cards=[
   {x:60, title:"Flow 1 · Pass-through (user)", tag:"Confluence · Splunk · Rally", rows:[
     {h:"① Sign-in · front-channel (browser)", k:"front", boxes:[["AI tool + browser","user device","dev"],["Vendor auth server","vendor SaaS","vendor"],["Entra ID","SSO · MFA · CA","bank"]], arrows:["auth code + PKCE","SAML / OIDC SSO"], res:"Result: vendor access + refresh token (vendor-issued)"},
     {h:"② Every MCP call · back-channel", k:"mcp", boxes:[["AI tool","user device","dev"],["Kong","policy only","bank"],["Vendor MCP","validates own token","vendor"]], arrows:["Bearer vendor token","same token, unchanged"], res:"Vendor MCP sees: the signed-in user"}]},
   {x:990, title:"Flow 2 · Broker (workload)", tag:"Databricks · AWS WIF", rows:[
     {h:"① Workload token · back-channel", k:"back", boxes:[["EKS OIDC issuer","AWS","dev"],["Agent pod","AWS","dev"],["Entra ID","fed. credential","bank"]], arrows:["projected SA token","client creds + JWT assertion"], res:"Result: Entra app-only token, aud = api://kong-mcp"},
     {h:"② Every MCP call · back-channel", k:"mcp", boxes:[["Agent pod","AWS","dev"],["Kong","validate + exchange","bank"],["Databricks MCP","Unity Catalog","vendor"]], arrows:["Bearer Entra token","Bearer Databricks token"], res:"Kong ⇄ /oidc/v1/token (RFC 8693) · MCP sees: agent-class SP"}]},
  ];
  for(const c of cards){
    const W=870; el("rect",{x:c.x,y:140,width:W,height:520,rx:18,fill:T.panel,stroke:T.panelB},svg);
    el("text",{x:c.x+30,y:186,"font-size":26,"font-weight":600,fill:T.text},svg,c.title);
    el("text",{x:c.x+W-30,y:186,"text-anchor":"end","font-size":16,fill:T.sub},svg,c.tag);
    c.rows.forEach((r,ri)=>{
      const y0=222+ri*215;
      el("text",{x:c.x+30,y:y0+16,"font-size":15,"font-weight":600,"letter-spacing":"0.04em",fill:T.k[r.k]},svg,r.h.toUpperCase());
      const bw=196,bh=74,gap=(W-60-3*bw)/2, by=y0+40;
      r.boxes.forEach((b,i)=>{const bx=c.x+30+i*(bw+gap);
        el("rect",{x:bx,y:by,width:bw,height:bh,rx:12,fill:T.bg,stroke:T.zoneInk[b[2]],"stroke-width":1.8},svg);
        el("text",{x:bx+bw/2,y:by+32,"text-anchor":"middle","font-size":18,"font-weight":600,fill:T.text},svg,b[0]);
        el("text",{x:bx+bw/2,y:by+55,"text-anchor":"middle","font-size":14,fill:T.sub},svg,b[1]);
        if(i<2){const ax=bx+bw+8, ax2=bx+bw+gap-10, ay=by+bh/2;
          const a={x1:ax,y1:ay,x2:ax2,y2:ay,stroke:T.k[r.k],"stroke-width":3,"marker-end":`url(#a-${r.k})`}; if(r.k==="front")a["stroke-dasharray"]="9 6";
          el("line",a,svg);
          const lines=wrap(svg,r.arrows[i],14,gap-10,500);
          lines.forEach((ln,j)=>el("text",{x:(ax+ax2)/2,y:ay-12-(lines.length-1-j)*17,"text-anchor":"middle","font-size":14,"font-weight":500,fill:T.text},svg,ln));
        }});
      const rw=tw(svg,r.res,16,500)+32;
      el("rect",{x:c.x+30,y:by+bh+22,width:rw,height:34,rx:17,fill:T.chip,stroke:T.panelB},svg);
      el("text",{x:c.x+46,y:by+bh+44,"font-size":16,"font-weight":500,fill:T.text},svg,r.res);
    });
  }
  // table
  const rows=[["Who issues the token the MCP server sees","Vendor (Atlassian / Splunk / Rally)","Databricks, via RFC 8693 token exchange"],
    ["Does Kong validate the token?","No: policy only (allowlist, rate limit, audit, egress)","Yes: Entra JWT checked locally, then exchanged"],
    ["Identity the MCP server sees","The signed-in user","Agent-class service principal"],
    ["Secrets held","Vendor tokens on the user device; client secret if the vendor issues one","None: workload identity federation end to end"]];
  const tx=60, ty=690, cw=[560,630,610], rh=70;
  el("rect",{x:tx,y:ty,width:1800,height:rh*4+50,rx:18,fill:T.panel,stroke:T.panelB},svg);
  const hd=["","Flow 1 · Pass-through","Flow 2 · Broker"]; let xx=tx;
  hd.forEach((h,i)=>{el("text",{x:xx+28,y:ty+34,"font-size":15,"font-weight":600,"letter-spacing":"0.06em",fill:T.sub},svg,h.toUpperCase()); xx+=cw[i];});
  rows.forEach((r,ri)=>{const y=ty+50+ri*rh; el("line",{x1:tx+20,y1:y,x2:tx+1780,y2:y,stroke:T.panelB},svg); let x=tx;
    r.forEach((c,ci)=>{const lines=wrap(svg,c,18,cw[ci]-50,ci?400:600); lines.forEach((ln,j)=>el("text",{x:x+28,y:y+30+j*23-(lines.length-1)*8,"font-size":18,"font-weight":ci?400:600,fill:T.text},svg,ln)); x+=cw[ci];});});
}
const p=new URLSearchParams(location.search);
document.fonts.load("16px 'IBM Plex Sans'").then(()=>{const f=p.get("flow")||"1",t=p.get("theme")||"dark"; if(f==="0") overview(t); else render(f,t);});
