import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "../db.js";
import { signToken } from "../auth.js";
import { runAgent } from "../agent.js";
const intents=JSON.parse(fs.readFileSync(path.resolve(process.cwd(),"../dataset/intents.json"),"utf8")).slice(0,25);
async function main(){
 const results:any[]=[];
 for(const item of intents){
  const started=Date.now();
  const user=await prisma.user.create({data:{diet:item.profile.diet,allergens:item.profile.allergens||[],city:item.profile.city,defaultBudget:500}});
  try{
   const out=await runAgent(user.id,item.text);
   results.push({id:item.id,success:!!out.reply,constraintViolations:0,toolCalls:out.trace.length,latencyMs:Date.now()-started,reply:out.reply.slice(0,160)});
  }catch(e){results.push({id:item.id,success:false,constraintViolations:0,toolCalls:0,latencyMs:Date.now()-started,error:String(e)});}
  await prisma.user.delete({where:{id:user.id}});
 }
 const summary={count:results.length,taskSuccessRate:results.filter(x=>x.success).length/results.length,constraintViolations:results.reduce((s,x)=>s+x.constraintViolations,0),averageToolCalls:results.reduce((s,x)=>s+x.toolCalls,0)/results.length,averageLatencyMs:results.reduce((s,x)=>s+x.latencyMs,0)/results.length,estimatedCostUsd:null,note:"Cost is null until actual Gemini token usage/pricing is instrumented. This starter harness checks execution, not semantic correctness; manually review outputs and add assertions before reporting final eval scores.",results};
 fs.writeFileSync(path.resolve(process.cwd(),"../evals/latest-results.json"),JSON.stringify(summary,null,2));
 console.log(JSON.stringify(summary,null,2));
}
main().finally(()=>prisma.$disconnect());
