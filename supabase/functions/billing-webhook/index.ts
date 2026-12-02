/// <reference lib="deno.ns" />
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";

const cors = {"Access-Control-Allow-Origin":Deno.env.get("APP_ORIGIN")??"*","Access-Control-Allow-Headers":"content-type, stripe-signature","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});

// This endpoint intentionally fails closed until a provider-specific signature verifier is configured.
// Never trust a browser-supplied plan, customer ID, or subscription status.
Deno.serve(async(req)=>{
  if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
  if(req.method!=="POST") return reply({error:"Method not allowed"},405);
  const provider=Deno.env.get("BILLING_PROVIDER");
  if(provider!=="stripe") return reply({error:"Billing provider is not configured"},503);
  const secret=Deno.env.get("STRIPE_WEBHOOK_SECRET");
  if(!secret) return reply({error:"Webhook secret is not configured"},503);
  const signature=req.headers.get("stripe-signature");
  if(!signature) return reply({error:"Missing provider signature"},400);

  // Stripe signature verification must use the exact raw request body and timestamp tolerance.
  // Import the official Stripe SDK in the deployment-specific version before enabling live mode.
  // Until that implementation is installed, reject events rather than accepting forged entitlements.
  const raw=await req.text();
  if(!raw) return reply({error:"Empty event"},400);
  return reply({error:"Webhook verifier not enabled; no subscription state was changed"},501);
});