import { useEffect, useMemo, useState } from "react";
import type { FormEvent, PointerEvent } from "react";
import { supabase, isSupabaseConfigured } from "./lib/supabase";
import {
  Activity, ArrowUp, Check, Cloud, Code2, Command, ExternalLink, FileCode2, Folder,
  Globe2, LayoutGrid, Library, LockKeyhole, Maximize2, Minimize2, MessageSquare, Monitor,
  ChevronDown, Copy, FilePlus2, LogOut, PanelLeftClose, PanelLeftOpen, Plus, Search, ShieldCheck, Sparkles, Terminal, Trash2, UserRound, X
} from "lucide-react";

type WindowId="studio"|"library"|"browser"|"console";
type DesktopWindow={id:WindowId;title:string;icon:string;minimized:boolean;maximized:boolean;closed:boolean;z:number};
type Message={id:string;role:"user"|"assistant"|"tool";content:string;payload?:Record<string,unknown>};
type Thread={id:string;title:string;created_at:string;updated_at:string};
type WindowPosition={x:number;y:number;width:number;height:number};
const appMeta:Record<WindowId,{title:string;sub:string}> = {
  studio:{title:"Business Studio",sub:"Your business, structured into five deliverables"},
  library:{title:"Library",sub:"Files and generated assets"},
  browser:{title:"Browser",sub:"Research and storefront preview"},
  console:{title:"Agent Console",sub:"Execution events and system activity"}
};

export function App(){
  const [session,setSession]=useState<any>(null);
  const [email,setEmail]=useState(""); const [password,setPassword]=useState("");
  const [authMode,setAuthMode]=useState<"signin"|"signup">("signin");
  const [authError,setAuthError]=useState(""); const [authBusy,setAuthBusy]=useState(false);
  const [workspace,setWorkspace]=useState<any>(null);
  const [profile,setProfile]=useState<any>(null);
  const [messages,setMessages]=useState<Message[]>([]);
  const [items,setItems]=useState<any[]>([]);
  const [kits,setKits]=useState<any[]>([]);
  const [prompt,setPrompt]=useState("");
  const [businessName,setBusinessName]=useState("");
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [active,setActive]=useState<WindowId>("studio");
  const [activePage,setActivePage]=useState<"work"|"desktop">("work");
  const [workSidebarOpen,setWorkSidebarOpen]=useState(true);
  const [threads,setThreads]=useState<Thread[]>([]);
  const [activeThreadId,setActiveThreadId]=useState<string|null>(null);
  const [threadSearch,setThreadSearch]=useState("");
  const [windowPositions,setWindowPositions]=useState<Record<WindowId,WindowPosition>>({studio:{x:18,y:12,width:62,height:72},library:{x:24,y:14,width:56,height:68},browser:{x:13,y:9,width:72,height:78},console:{x:27,y:18,width:54,height:62}});
  const [dragState,setDragState]=useState<{id:WindowId;pointerX:number;pointerY:number;x:number;y:number}|null>(null);
  const [resizeState,setResizeState]=useState<{id:WindowId;pointerX:number;pointerY:number;width:number;height:number}|null>(null);
  const [startOpen,setStartOpen]=useState(false);
  const [profileOpen,setProfileOpen]=useState(false);
  const [windows,setWindows]=useState<DesktopWindow[]>([
    {id:"studio",title:"Business Studio",icon:"studio",minimized:false,maximized:false,closed:false,z:4},
    {id:"library",title:"Library",icon:"library",minimized:true,maximized:false,closed:false,z:3},
    {id:"browser",title:"Browser",icon:"browser",minimized:true,maximized:false,closed:false,z:2},
    {id:"console",title:"Agent Console",icon:"console",minimized:true,maximized:false,closed:false,z:1}
  ]);
  const [preview,setPreview]=useState("");
  const [tab,setTab]=useState<"preview"|"notes"|"github">("preview");
  const configured=isSupabaseConfigured && !!supabase;

  useEffect(()=>{
    if(!supabase)return;
    supabase.auth.getSession().then(({data})=>setSession(data.session));
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,next)=>setSession(next));
    return ()=>subscription.unsubscribe();
  },[]);

  const refresh=async(preferredThreadId?:string|null)=>{
    const client=supabase;
    if(!client||!session?.user)return;
    const uid=session.user.id;
    const [{data:p},{data:w},{data:t},{data:l},{data:k}]=await Promise.all([
      client.from("profiles").select("*").eq("id",uid).maybeSingle(),
      client.from("workspaces").select("*").eq("user_id",uid).order("created_at").limit(1).maybeSingle(),
      client.from("chat_threads").select("*").eq("user_id",uid).order("updated_at",{ascending:false}).limit(100),
      client.from("library_items").select("*").eq("user_id",uid).order("updated_at",{ascending:false}).limit(100),
      client.from("business_kits").select("*").eq("user_id",uid).order("created_at",{ascending:false}).limit(10)
    ]);
    setProfile(p);setWorkspace(w);
    if(w?.desktop_state?.windowPositions)setWindowPositions(old=>({...old,...w.desktop_state.windowPositions}));
    if(Array.isArray(w?.desktop_state?.windows))setWindows(old=>old.map(item=>{const saved=w.desktop_state.windows.find((entry:any)=>entry.id===item.id);return saved?{...item,minimized:!!saved.minimized,maximized:!!saved.maximized,closed:!!saved.closed}:item;}));
    if(w?.desktop_state?.activeWindow&&["studio","library","browser","console"].includes(w.desktop_state.activeWindow))setActive(w.desktop_state.activeWindow);
    setThreads((t??[]) as Thread[]);setItems(l??[]);setKits(k??[]);
    const latest=k?.[0]; if(latest)setPreview(latest.storefront_code??"");
    if(w){
      let list=(t??[]) as Thread[];
      if(!list.length){
        const {data:created}=await client.from("chat_threads").insert({workspace_id:w.id,user_id:uid,title:"New chat"}).select("*").single();
        if(created)list=[created as Thread];
        setThreads(list);
      }
      const selected=list.find(x=>x.id===(preferredThreadId??activeThreadId))??list[0];
      if(selected){
        setActiveThreadId(selected.id);
        const {data:threadMessages}=await client.from("chat_messages").select("*").eq("thread_id",selected.id).order("created_at");
        setMessages((threadMessages??[]).map((x:any)=>({id:x.id,role:x.role,content:x.content,payload:x.tool_payload})));
      }
    }
  };
  useEffect(()=>{void refresh();},[session?.user?.id]);
  useEffect(()=>{
    const client=supabase;
    if(!client||!workspace?.id)return;
    const workspaceId=workspace.id;
    const timer=window.setTimeout(()=>{
      void client.from("workspaces").update({desktop_state:{windowPositions,windows:windows.map(w=>({id:w.id,minimized:w.minimized,maximized:w.maximized,closed:w.closed})),activeWindow:active}}).eq("id",workspaceId);
    },450);
    return ()=>window.clearTimeout(timer);
  },[workspace?.id,windowPositions,windows,active]);
  useEffect(()=>{
    const onKeyDown=(event:KeyboardEvent)=>{
      if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==="k"){event.preventDefault();void createThread();}
      if(event.key==="Escape"){setStartOpen(false);setProfileOpen(false);}
      if(event.altKey&&event.key==="F4"&&activePage==="desktop"){event.preventDefault();closeWindow(active);}
    };
    window.addEventListener("keydown",onKeyDown);
    return ()=>window.removeEventListener("keydown",onKeyDown);
  },[session?.user?.id,workspace?.id,activePage,active,windows]);

  const open=(id:WindowId)=>{
    setActivePage("desktop");setActive(id);setStartOpen(false);
    setWindows(old=>old.map(w=>w.id===id?{...w,minimized:false,closed:false,z:Math.max(...old.map(x=>x.z))+1}:w));
  };
  const minimize=(id:WindowId)=>setWindows(old=>old.map(w=>w.id===id?{...w,minimized:true}:w));
  const closeWindow=(id:WindowId)=>{const fallback=windows.filter(w=>w.id!==id&&!w.closed&&!w.minimized).sort((a,b)=>b.z-a.z)[0];setWindows(old=>old.map(w=>w.id===id?{...w,minimized:true,closed:true}:w));if(active===id&&fallback)setActive(fallback.id);};
  const toggleMax=(id:WindowId)=>setWindows(old=>old.map(w=>w.id===id?{...w,maximized:!w.maximized}:w));
  const createThread=async()=>{
    if(!supabase||!session?.user||!workspace)return;
    const {data,error}=await supabase.from("chat_threads").insert({workspace_id:workspace.id,user_id:session.user.id,title:"New chat"}).select("*").single();
    if(error){setNotice(error.message);return;}
    setThreads(old=>[data as Thread,...old]);setActiveThreadId(data.id);setMessages([]);setPrompt("");setActivePage("work");
  };
  const selectThread=async(id:string)=>{
    if(!supabase)return;
    setActiveThreadId(id);setActivePage("work");setNotice("");
    const {data,error}=await supabase.from("chat_messages").select("*").eq("thread_id",id).order("created_at");
    if(error){setNotice(error.message);return;}
    setMessages((data??[]).map((x:any)=>({id:x.id,role:x.role,content:x.content,payload:x.tool_payload})));
  };
  const deleteThread=async(id:string)=>{
    if(!supabase)return;
    const {error}=await supabase.from("chat_threads").delete().eq("id",id);
    if(error){setNotice(error.message);return;}
    const next=threads.filter(t=>t.id!==id);setThreads(next);
    if(activeThreadId===id){
      if(next[0])void selectThread(next[0].id);
      else {setActiveThreadId(null);setMessages([]);void createThread();}
    }
  };
  const startWindowDrag=(e:PointerEvent<HTMLDivElement>,id:WindowId)=>{
    if((e.target as HTMLElement).closest("button"))return;
    const pos=windowPositions[id];if(!pos)return;
    const canvas=e.currentTarget.closest(".desktop-canvas");
    if(!canvas)return;
    e.currentTarget.setPointerCapture(e.pointerId);open(id);
    setDragState({id,pointerX:e.clientX,pointerY:e.clientY,x:pos.x,y:pos.y});
  };
  const moveWindow=(e:PointerEvent<HTMLDivElement>,id:WindowId)=>{
    if(!dragState||dragState.id!==id)return;
    const canvas=e.currentTarget.closest(".desktop-canvas") as HTMLElement|null;
    if(!canvas)return;
    const rect=canvas.getBoundingClientRect();const pos=windowPositions[id];
    const x=Math.max(0,Math.min(100-pos.width,dragState.x+(e.clientX-dragState.pointerX)/rect.width*100));
    const y=Math.max(0,Math.min(100-pos.height,dragState.y+(e.clientY-dragState.pointerY)/rect.height*100));
    setWindowPositions(old=>({...old,[id]:{...old[id],x,y}}));
  };
  const startWindowResize=(e:PointerEvent<HTMLDivElement>,id:WindowId)=>{
    e.stopPropagation();const pos=windowPositions[id];if(!pos)return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setResizeState({id,pointerX:e.clientX,pointerY:e.clientY,width:pos.width,height:pos.height});
  };
  const resizeWindow=(e:PointerEvent<HTMLDivElement>,id:WindowId)=>{
    if(!resizeState||resizeState.id!==id)return;
    const canvas=e.currentTarget.closest(".desktop-canvas") as HTMLElement|null;if(!canvas)return;
    const rect=canvas.getBoundingClientRect();const pos=windowPositions[id];
    const minWidth=340/rect.width*100;const minHeight=280/rect.height*100;
    const width=Math.max(minWidth,Math.min(100-pos.x,resizeState.width+(e.clientX-resizeState.pointerX)/rect.width*100));
    const height=Math.max(minHeight,Math.min(100-pos.y,resizeState.height+(e.clientY-resizeState.pointerY)/rect.height*100));
    setWindowPositions(old=>({...old,[id]:{...old[id],width,height}}));
  };

  const signIn=async(e:FormEvent)=>{
    e.preventDefault();if(!supabase)return;setAuthBusy(true);setAuthError("");
    const result=authMode==="signin"?await supabase.auth.signInWithPassword({email,password}):await supabase.auth.signUp({email,password});
    if(result.error)setAuthError(result.error.message);
    else if(authMode==="signup"&&!result.data.session)setAuthError("Check your email to confirm your account, then sign in.");
    setAuthBusy(false);
  };
  const signOut=async()=>{await supabase?.auth.signOut();setWorkspace(null);setMessages([]);setThreads([]);setActiveThreadId(null);};

  const send=async(e:FormEvent)=>{
    e.preventDefault();if(!supabase||!session||!workspace||!prompt.trim()||busy)return;
    const text=prompt.trim();setPrompt("");setBusy(true);setNotice("");
    let threadId=activeThreadId;
    if(!threadId){
      const {data:created,error:createError}=await supabase.from("chat_threads").insert({workspace_id:workspace.id,user_id:session.user.id,title:"New chat"}).select("*").single();
      if(createError||!created){setNotice(createError?.message??"Could not create a conversation.");setBusy(false);return;}
      threadId=created.id;setActiveThreadId(threadId);setThreads(old=>[created as Thread,...old]);
    }
    const local:Message={id:crypto.randomUUID(),role:"user",content:text};
    setMessages(old=>[...old,local]);
    const {error:msgError}=await supabase.from("chat_messages").insert({workspace_id:workspace.id,user_id:session.user.id,thread_id:threadId,role:"user",content:text});
    if(msgError){setNotice(msgError.message);setBusy(false);return;}
    const currentThread=threads.find(t=>t.id===threadId);
    const activityTime=new Date().toISOString();
    if(!currentThread||currentThread.title==="New chat"){
      const title=text.length>48?text.slice(0,45)+"…":text;
      await supabase.from("chat_threads").update({title,updated_at:activityTime}).eq("id",threadId);
      setThreads(old=>old.map(t=>t.id===threadId?{...t,title,updated_at:activityTime}:t));
    }else{
      await supabase.from("chat_threads").update({updated_at:activityTime}).eq("id",threadId);
      setThreads(old=>old.map(t=>t.id===threadId?{...t,updated_at:activityTime}:t));
    }
    const {data:job,error}=await supabase.from("agent_jobs").insert({
      workspace_id:workspace.id,user_id:session.user.id,prompt:text,
      business_input:{business_name:businessName||undefined,thread_id:threadId},execution_mode:"immediate"
    }).select("*").single();
    if(error){setNotice(error.message);setBusy(false);await refresh();return;}
    setMessages(old=>[...old,{id:crypto.randomUUID(),role:"tool",content:"Job queued. Checking trial or subscription credits…",payload:{job_id:job.id,status:"queued"}}]);
    const {data:run,error:runError}=await supabase.functions.invoke("process-agent-jobs",{body:{job_id:job.id}});
    if(runError)setNotice(runError.message);
    else if(run?.results?.[0]?.status==="failed")setNotice(run.results[0].error);
    await refresh(threadId);setBusy(false);
  };

  const currentKit=kits[0];
  const remaining=profile?.runs_remaining??0;
  const trialDays=profile?.trial_ends_at?Math.max(0,Math.ceil((new Date(profile.trial_ends_at).getTime()-Date.now())/86400000)):0;
  const fileGroups=useMemo(()=>items.reduce((acc:any,item:any)=>{const key=item.folder_path||"/";(acc[key]??=[]).push(item);return acc;},{}),[items]);

  if(!session)return <main className="auth-page">
    <div className="auth-left"><div className="brand"><div className="brand-mark">A</div><span>AETHER <i>DESK</i></span></div>
      <nav className="landing-nav" aria-label="Main navigation"><a href="#product">Product</a><a href="#how-it-works">How it works</a><a href="#faq">FAQ</a><a className="landing-nav-cta" href="#get-started">Start free <ArrowUp size={14}/></a></nav>
      <div className="auth-copy"><div className="eyebrow"><span className="pulse"/> YOUR AI BUSINESS BUILDER</div><h1>Build a business<br/>that runs on <em>its own.</em></h1>
        <p>Meet Aether, your AI business partner. Bring an idea; get the strategy, storefront and launch materials to turn it into something real.</p>
        <div className="auth-points"><span><ShieldCheck size={16}/> One private workspace</span><span><LockKeyhole size={16}/> Review before launch</span><span><Code2 size={16}/> Exportable storefront code</span></div><div className="trial-card"><div><b>7-day free trial</b><span>2 complete business builds included</span></div><div className="planned-price"><b>$19</b><span>/ month · planned</span></div><small>Paid checkout is not active in this preview. No payment is collected.</small></div>
      </div><div className="auth-foot">AETHER DESK <span>BUILD WITH INTENT.</span></div>
    </div>
    <div className="auth-right"><form className="auth-card" onSubmit={signIn}>
      <div className="eyebrow">WELCOME {authMode==="signin"?"BACK":"ABOARD"}</div><h2>{authMode==="signin"?"Sign in":"Create your workspace"}</h2><p className="muted">Access your business workspace and agent history.</p>
      {!configured&&<div className="notice">Supabase is not configured. Add the VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY environment variables.</div>}
      <label>Email address<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com"/></label>
      <label>Password<input type="password" required minLength={8} value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 8 characters"/></label>
      {authError&&<div className="error">{authError}</div>}
      <button className="primary full" disabled={!configured||authBusy}>{authBusy?"Please wait…":authMode==="signin"?"Sign in":"Create account"} <ArrowUp size={15}/></button>
      <p className="switch-auth">{authMode==="signin"?"New to Aether Desk?":"Already have an account?"} <button type="button" onClick={()=>{setAuthMode(authMode==="signin"?"signup":"signin");setAuthError("");}}>{authMode==="signin"?"Create an account":"Sign in"}</button></p>
      <div className="fineprint">By continuing, you agree to use generated business materials responsibly and review them before publication.</div>
    </form></div>
    <section className="marketing-sections" id="product"><div className="marketing-section-heading"><span className="eyebrow">FROM IDEA TO FIRST VERSION</span><h2>Everything you need<br/>to <em>get moving.</em></h2><p>A clear set of deliverables, organized in one workspace. No inflated promises. Just a practical starting point.</p></div><div className="marketing-feature-grid" id="how-it-works"><article className="marketing-feature feature-large"><span className="feature-icon"><Sparkles size={19}/></span><h3>A business blueprint</h3><p>Positioning, audience, offer and a practical plan for validating the idea before investing in it.</p><span className="feature-index">01 / STRATEGY</span></article><article className="marketing-feature"><span className="feature-icon"><Globe2 size={19}/></span><h3>A storefront to build on</h3><p>Generated website code you can review, edit and publish.</p><span className="feature-index">02 / WEBSITE</span></article><article className="marketing-feature"><span className="feature-icon"><Activity size={19}/></span><h3>Growth foundations</h3><p>Search presence and campaign concepts to guide your first customer acquisition tests.</p><span className="feature-index">03 / GROWTH</span></article><article className="marketing-feature"><span className="feature-icon"><Folder size={19}/></span><h3>Launch materials</h3><p>A launch playbook and organized files, saved in your workspace for the next iteration.</p><span className="feature-index">04 / DELIVERY</span></article></div><div className="marketing-proof"><div><strong>5</strong><span>business deliverables</span></div><div><strong>1</strong><span>private workspace</span></div><div><strong>0</strong><span>code required from you</span></div></div><section className="marketing-faq" id="faq"><div><span className="eyebrow">GOOD QUESTIONS</span><h2>Before you build.</h2><p>Know what the current product does — and what still needs your review.</p></div><div className="faq-list"><details><summary>Do I need to know how to code?</summary><p>No. Aether generates the initial storefront code and business materials. You can review the output without writing code yourself.</p></details><details><summary>Does Aether publish everything automatically?</summary><p>No. Generated materials are a starting point. Review facts, claims, pricing and code before publishing anything publicly.</p></details><details><summary>Where are my files saved?</summary><p>Your generated deliverables are organized in your private workspace Library and can be connected to the project repository.</p></details><details><summary>Is paid checkout available?</summary><p>Not in this preview. The current sign-up flow does not collect payment details.</p></details></div></section><div className="marketing-bottom-cta" id="get-started"><span className="eyebrow">YOUR NEXT STEP</span><h2>Bring the idea.<br/><em>Build the first version.</em></h2><a href="#top" onClick={e=>{e.preventDefault();document.querySelector<HTMLInputElement>(".auth-card input")?.scrollIntoView({behavior:"smooth",block:"center"});document.querySelector<HTMLInputElement>(".auth-card input")?.focus();}}>Create your workspace <ArrowUp size={15}/></a></div><footer className="marketing-footer"><span className="brand"><span className="brand-mark">A</span>AETHER <i>DESK</i></span><span>Build with intent. Review before launch.</span><span>© 2026 Aether Desk</span></footer></section>
  </main>;

  return <div className="app-shell">
    <header className="topbar"><div className="brand compact"><div className="brand-mark">A</div><span>AETHER <i>DESK</i></span></div>
      <div className="top-center"><div className="page-switch" role="tablist" aria-label="Workspace pages"><button type="button" role="tab" aria-selected={activePage==="work"} className={activePage==="work"?"selected":""} onClick={()=>setActivePage("work")}><MessageSquare size={14}/> Work</button><button type="button" role="tab" aria-selected={activePage==="desktop"} className={activePage==="desktop"?"selected":""} onClick={()=>setActivePage("desktop")}><Monitor size={14}/> Desktop</button></div><span className="workspace-name">{workspace?.name??"Loading workspace"}</span></div>
      <div className="top-actions"><div className="plan-chip"><span className="pulse"/>{profile?.plan_tier==="pro"?"PRO PLAN":"TRIAL"} <b>{remaining} RUNS</b></div><div className="profile-wrap"><button className={`avatar ${profileOpen?"is-open":""}`} onClick={()=>setProfileOpen(v=>!v)} aria-expanded={profileOpen} aria-haspopup="dialog" title="Account menu">{session.user.email?.[0]?.toUpperCase()??"U"}<ChevronDown size={11}/></button>{profileOpen&&<div className="profile-popover" role="dialog" aria-label="Account menu"><div className="profile-popover-head"><div className="profile-avatar-large"><UserRound size={19}/></div><div className="profile-identity"><strong>Account</strong><span>{session.user.email}</span></div></div><div className="profile-stats"><div><span>PLAN</span><b>{String(profile?.plan_tier??"TRIAL").toUpperCase()}</b></div><div><span>RUN CREDITS</span><b>{remaining}</b></div><div><span>TRIAL TIME LEFT</span><b>{trialDays} days</b></div></div><button className="profile-signout" onClick={signOut}><LogOut size={14}/> Sign out</button></div>}</div></div>
    </header>
    <aside className="rail">
      <button className="rail-btn selected" title="Workspace"><LayoutGrid size={18}/></button><button className="rail-btn" onClick={()=>open("studio")} title="Studio"><Sparkles size={18}/></button><button className="rail-btn" onClick={()=>open("library")} title="Library"><Library size={18}/></button><button className="rail-btn" onClick={()=>open("browser")} title="Browser"><Globe2 size={18}/></button><button className="rail-btn" onClick={()=>open("console")} title="Console"><Terminal size={18}/></button>
    </aside>
    <main className={`workspace page-${activePage}`}>
      {activePage==="work"&&<section className="chat-pane"><div className={`work-layout ${workSidebarOpen?"sidebar-open":"sidebar-collapsed"}`}><aside className="work-sidebar" aria-label="Work navigation"><button className="work-new-chat" onClick={()=>void createThread()}><Plus size={15}/><span>New chat</span><kbd>⌘ K</kbd></button><div className="work-sidebar-search"><Search size={14}/><input aria-label="Search conversations" placeholder="Search chats" value={threadSearch} onChange={e=>setThreadSearch(e.target.value)}/></div><div className="work-sidebar-label">WORKSPACE</div><button className="work-nav-item" onClick={()=>open("library")}><Library size={15}/><span>Library</span></button><button className="work-nav-item" onClick={()=>open("studio")}><Sparkles size={15}/><span>Business Studio</span></button><div className="work-sidebar-bottom"><span className="work-sidebar-label">YOUR CHATS</span><div className="thread-list">{threads.filter(t=>t.title.toLowerCase().includes(threadSearch.toLowerCase())).map(t=><div className={`thread-row ${activeThreadId===t.id?"active":""}`} key={t.id}><button className="thread-select" onClick={()=>void selectThread(t.id)} title={t.title}><MessageSquare size={13}/><span>{t.title}</span></button><button className="thread-delete" title="Delete conversation" aria-label={`Delete ${t.title}`} onClick={()=>void deleteThread(t.id)}><Trash2 size={12}/></button></div>)}{threads.length===0&&<div className="thread-empty">Your conversations will appear here.</div>}{threads.length>0&&threads.every(t=>!t.title.toLowerCase().includes(threadSearch.toLowerCase()))&&<div className="thread-empty">No matching conversations.</div>}</div><div className="sidebar-account"><span className="live-dot"/> Private workspace</div></div></aside><div className="chat-main">
        <div className="chat-head"><div className="chat-heading-group"><button className="sidebar-toggle" onClick={()=>setWorkSidebarOpen(v=>!v)} title={workSidebarOpen?"Collapse sidebar":"Expand sidebar"} aria-label={workSidebarOpen?"Collapse sidebar":"Expand sidebar"}>{workSidebarOpen?<PanelLeftClose size={17}/>:<PanelLeftOpen size={17}/>}</button><div><div className="eyebrow">AETHER AGENT <span className="live-dot"/></div><h2>{threads.find(t=>t.id===activeThreadId)?.title??"What are we building?"}</h2></div></div><button className="subtle-btn" onClick={()=>void createThread()}><Plus size={15}/> New chat</button></div>
        <div className="chat-scroll">
          {messages.length===0?<div className="welcome">
            <div className="agent-orb"><Cloud size={29}/></div><h3>Build a business that runs on its own.</h3><p>Meet Aether, the AI employee who turns your idea into a practical business starter kit. Start with a prompt, then shape every deliverable.</p>
            <div className="suggestions"><button onClick={()=>setPrompt("I have an idea. Help me validate it and turn it into a business.")}>I have an idea <ArrowUp size={13}/></button><button onClick={()=>setPrompt("I already have a website. Help me improve the business behind it.")}>I have a website <ArrowUp size={13}/></button><button onClick={()=>setPrompt("Surprise me with a realistic business opportunity based on an underserved customer problem.")}>Surprise me <ArrowUp size={13}/></button></div>
          </div>:messages.map(m=><div className={`message ${m.role}`} key={m.id}><div className="message-avatar">{m.role==="user"?"Y":m.role==="tool"?<Terminal size={14}/>:<Sparkles size={14}/>}</div><div className="message-body"><div className="message-meta"><div className="message-role">{m.role==="user"?"YOU":m.role==="tool"?"AGENT ACTIVITY":"AETHER"}</div><button className="message-action" title="Copy message" aria-label="Copy message" onClick={()=>void navigator.clipboard.writeText(m.content).catch(()=>setNotice("Clipboard access was blocked by the browser."))}><Copy size={13}/></button></div><p>{m.content}</p>{m.payload&&<div className="tool-meta"><span>{String(m.payload.status??"event").toUpperCase()}</span>{Boolean(m.payload.job_id)&&<code>{String(m.payload.job_id).slice(0,8)}</code>}</div>}</div></div>)}
          {busy&&<div className="thinking"><span/><span/><span/> <small>Working through the business build…</small></div>}
          {notice&&<div className="notice inline-notice">{notice}</div>}
        </div>
        <form className="composer" onSubmit={send}><div className="composer-top"><input value={businessName} onChange={e=>setBusinessName(e.target.value)} placeholder="Business name (optional)"/><span>BUSINESS CONTEXT</span></div><textarea value={prompt} onChange={e=>setPrompt(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();e.currentTarget.form?.requestSubmit();}}} placeholder="Ask Aether to build a business that… Tell it your idea, audience or problem." rows={2}/><div className="composer-bottom"><div className="composer-tools"><button type="button" className="composer-tool" title="Browse generated files" onClick={()=>open("library")}><FilePlus2 size={15}/><span>Add from Library</span></button><span><Command size={13}/> Enter to send · Shift + Enter for a new line</span></div><button className="send-btn" disabled={busy||!prompt.trim()||!workspace}><ArrowUp size={17}/></button></div></form>
        <div className="chat-disclaimer">AI-generated plans and code require human review before launch.</div></div></div>
      </section>}
      {activePage==="desktop"&&<section className="desktop-pane">
        <div className="desktop-toolbar"><div><span className="eyebrow">YOUR DESKTOP</span><span className="desktop-label">Workspace / Home</span></div><button className="icon-btn" onClick={()=>open("console")}><Activity size={16}/></button></div>
        <div className="desktop-canvas">
          <div className="desktop-grid">
            <button onClick={()=>open("studio")}><div className="desktop-icon studio-icon"><Sparkles size={21}/></div><span>Business Studio</span></button>
            <button onClick={()=>open("library")}><div className="desktop-icon"><Folder size={21}/></div><span>Library</span></button>
            <button onClick={()=>open("browser")}><div className="desktop-icon browser-icon"><Globe2 size={21}/></div><span>Browser</span></button>
            <button onClick={()=>open("console")}><div className="desktop-icon console-icon"><Terminal size={21}/></div><span>Agent Console</span></button>
          </div>
          {windows.filter(w=>!w.minimized&&!w.closed).map(w=><section key={w.id} className={`app-window ${w.maximized?"maximized":""} ${w.id===active?"focused":""}`} style={{zIndex:w.z,...(w.maximized?{}:{left:`${windowPositions[w.id].x}%`,top:`${windowPositions[w.id].y}%`,width:`${windowPositions[w.id].width}%`,height:`${windowPositions[w.id].height}%`})}} onMouseDown={()=>open(w.id)}>
            <div className="window-titlebar" onPointerDown={e=>startWindowDrag(e,w.id)} onPointerMove={e=>moveWindow(e,w.id)} onPointerUp={()=>setDragState(null)} onPointerCancel={()=>setDragState(null)}><div className="window-name"><span className="window-symbol">{w.id==="studio"?<Sparkles size={14}/>:w.id==="library"?<Library size={14}/>:w.id==="browser"?<Globe2 size={14}/>:<Terminal size={14}/>}</span>{appMeta[w.id].title}</div><div className="window-controls"><button onClick={e=>{e.stopPropagation();minimize(w.id)}}><Minimize2 size={13}/></button><button title={w.maximized?"Restore window":"Maximize window"} aria-label={w.maximized?"Restore window":"Maximize window"} onClick={e=>{e.stopPropagation();toggleMax(w.id)}}>{w.maximized?<Minimize2 size={13}/>:<Maximize2 size={13}/>}</button><button title="Close window" aria-label="Close window" onClick={e=>{e.stopPropagation();closeWindow(w.id)}}><X size={14}/></button></div></div>
            <div className="window-subtitle">{appMeta[w.id].sub}</div>
            {w.id==="studio"&&<div className="window-content studio-content">
              {currentKit?<><div className="kit-heading"><div><div className="eyebrow">LATEST BUSINESS KIT</div><h3>{String((currentKit.business_blueprint as any)?.name_options?.[0]??"Business concept")}</h3></div><span className="status-pill success"><Check size={12}/> GENERATED</span></div>
                <div className="pillar-grid">{[["01","Business blueprint",currentKit.business_blueprint],["02","Storefront",currentKit.storefront_code],["03","Google presence",currentKit.google_presence_plan],["04","Ad campaigns",currentKit.ad_campaigns],["05","Launch playbook",currentKit.launch_playbook]].map(([n,title,data])=><button key={String(n)} className="pillar" onClick={()=>{setTab(title==="Storefront"?"preview":"notes");open("browser");}}><span>{n}</span><b>{String(title)}</b><small>{typeof data==="string"?"HTML source":"Structured deliverable"}</small></button>)}</div>
                <div className="kit-footer"><span><Check size={13}/> Saved to Library</span><a href="https://github.com/yazoniplay/AI-buisness-creator" target="_blank" rel="noreferrer">View repository <ExternalLink size={12}/></a></div>
              </>:<div className="empty-window"><div className="empty-mark"><Sparkles size={19}/></div><b>Your first business build starts here.</b><p>Send an idea in the chat to generate the five business deliverables.</p><button className="text-action" onClick={()=>document.querySelector<HTMLTextAreaElement>(".composer textarea")?.focus()}>Write an idea <ArrowUp size={13}/></button></div>}
            </div>}
            {w.id==="library"&&<div className="window-content library-content"><div className="file-toolbar"><div className="searchbox"><Search size={13}/><span>Search files</span></div><span className="muted-small">{items.length} ITEMS</span></div>{items.length===0?<div className="empty-small">Your generated files will appear here.</div>:Object.entries(fileGroups).map(([folder,entries]:any)=><div className="folder-group" key={folder}><div className="folder-name"><Folder size={13}/>{folder}</div>{entries.map((file:any)=><button className="file-row" key={file.id} onClick={()=>{setPreview(file.content);setTab(file.file_name.endsWith(".html")?"preview":"notes");open("browser");}}><FileCode2 size={14}/><span>{file.file_name}</span>{file.github_commit_url?<Check size={13} className="green"/>:<span className="pending">LOCAL</span>}</button>)}</div>)}</div>}
            {w.id==="browser"&&<div className="window-content browser-content"><div className="browser-tabs"><button className={tab==="preview"?"active":""} onClick={()=>setTab("preview")}>Live preview</button><button className={tab==="notes"?"active":""} onClick={()=>setTab("notes")}>Research notes</button><button className={tab==="github"?"active":""} onClick={()=>setTab("github")}>GitHub</button></div>{tab==="preview"?<div className="preview-frame">{preview?<iframe title="Storefront preview" sandbox="allow-forms allow-scripts" srcDoc={preview}/>:<div className="empty-small">A generated storefront preview will appear here.</div>}</div>:tab==="github"?<div className="github-panel"><div className="github-mark"><Code2 size={20}/></div><b>yazoniplay / AI-buisness-creator</b><p>Generated project files are published to the connected repository.</p><a href="https://github.com/yazoniplay/AI-buisness-creator" target="_blank" rel="noreferrer">Open repository <ExternalLink size={13}/></a></div>:<div className="empty-small">Research notes and launch assumptions will be available with the generated kit.</div>}</div>}
            {w.id==="console"&&<div className="window-content console-content"><div className="console-line"><span className="console-time">SYSTEM</span><span>Workspace initialized.</span><b>READY</b></div>{messages.filter(m=>m.role==="tool").map(m=><div className="console-line" key={m.id}><span className="console-time">AGENT</span><span>{m.content}</span><b>{String(m.payload?.status??"INFO").toUpperCase()}</b></div>)}{busy&&<div className="console-line"><span className="console-time">AGENT</span><span>Processing requested build…</span><b className="working">RUNNING</b></div>}</div>}
            {!w.maximized&&<div className="window-resize-handle" role="presentation" onPointerDown={e=>startWindowResize(e,w.id)} onPointerMove={e=>resizeWindow(e,w.id)} onPointerUp={()=>setResizeState(null)} onPointerCancel={()=>setResizeState(null)}/>}
          </section>)}
          <div className="desktop-watermark"><div className="watermark-a">A</div><span>BUILD WITH INTENT.</span></div>{startOpen&&<div className="desktop-start-menu"><div className="start-menu-heading"><div className="brand-mark">A</div><div><b>Aether Desk</b><span>Workspace apps</span></div></div>{([["studio","Business Studio"],["library","Library"],["browser","Browser"],["console","Agent Console"]] as [WindowId,string][]).map(([id,label])=><button key={id} onClick={()=>open(id)}>{id==="studio"?<Sparkles size={15}/>:id==="library"?<Library size={15}/>:id==="browser"?<Globe2 size={15}/>:<Terminal size={15}/>}<span>{label}</span></button>)}<button className="start-work" onClick={()=>{setActivePage("work");setStartOpen(false);}}><MessageSquare size={15}/>Return to Work</button></div>}
        </div>
        <div className="taskbar"><button className={`task-home ${startOpen?"active":""}`} onClick={()=>setStartOpen(v=>!v)} aria-label="Open Start menu" aria-expanded={startOpen}><Command size={16}/></button><div className="task-apps">{windows.filter(w=>!w.closed).map(w=><button key={w.id} title={w.title} aria-label={w.title} className={`task-app ${active===w.id&&!w.minimized?"active":""} ${w.minimized?"dim":""}`} onClick={()=>w.minimized?open(w.id):active===w.id?minimize(w.id):open(w.id)}>{w.id==="studio"?<Sparkles size={15}/>:w.id==="library"?<Library size={15}/>:w.id==="browser"?<Globe2 size={15}/>:<Terminal size={15}/>}<span>{w.title}</span></button>)}</div><div className="task-status"><span className="live-dot"/>{busy?"AGENT WORKING":"ALL SYSTEMS IDLE"}<span className="task-clock">{new Date().toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}</span></div></div>
      </section>}
    </main>
    <footer className="statusbar"><span><span className="live-dot"/> CONNECTED</span><span>{profile?.plan_tier==="trial"?`TRIAL · ${trialDays} DAYS LEFT`:String(profile?.plan_tier??"ACCOUNT")}</span><span>{remaining} RUN CREDITS</span><span className="status-right">AETHER DESK / 0.1.0</span></footer>
  </div>;
}