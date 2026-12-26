import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { addToCart,cancelOrder,getMenu,placeOrder,previewOrder,searchRestaurants,trackOrder,viewCart } from "./commerce.js";
import { userFromToken } from "./auth.js";
import type { Request,Response } from "express";

function serverFor(userId:string){
 const s=new McpServer({name:"twiggy-genie",version:"1.0.0"});
 const wrap=(fn:(a:any)=>Promise<any>)=>async(a:any)=>{try{return {content:[{type:"text" as const,text:JSON.stringify(await fn(a))}]};}catch(e){return {isError:true,content:[{type:"text" as const,text:e instanceof Error?e.message:"Tool failed"}]};}};
 s.tool("search_restaurants","Search open restaurants using city, cuisine, rating, price, spice and ETA filters.",{city:z.string().optional(),cuisine:z.string().optional(),minRating:z.number().optional(),maxPrice:z.number().optional(),maxEta:z.number().optional(),vegOnly:z.boolean().optional(),spiceLevel:z.number().min(1).max(5).optional()},wrap(a=>searchRestaurants(userId,a)));
 s.tool("get_menu","Get a restaurant menu. Each dish includes an eligibility flag for this authenticated user.",{restaurant_id:z.string()},wrap(a=>getMenu(a.restaurant_id,userId)));
 s.tool("add_to_cart","Add an eligible dish to the authenticated user's cart.",{dish_id:z.string(),quantity:z.number().int().min(1).max(20)},wrap(a=>addToCart(userId,a.dish_id,a.quantity)));
 s.tool("view_cart","View the authenticated user's current cart and total.",{},wrap(()=>viewCart(userId)));
 s.tool("preview_order","Validate cart and create a short-lived, single-use confirmation id. Show preview and wait for explicit user approval.",{},wrap(()=>previewOrder(userId)));
 s.tool("place_order","Place an order only with a valid confirmation id from preview_order and after explicit user approval.",{confirmation_id:z.string()},wrap(a=>placeOrder(userId,a.confirmation_id)));
 s.tool("track_order","Track an order owned by this user.",{order_id:z.string()},wrap(a=>trackOrder(userId,a.order_id)));
 s.tool("cancel_order","Cancel an eligible order owned by this user.",{order_id:z.string()},wrap(a=>cancelOrder(userId,a.order_id)));
 return s;
}
export async function handleMcp(req:Request,res:Response){
 try{
  const h=req.headers.authorization||"";
  if(!h.startsWith("Bearer ")) return res.status(401).json({error:"Bearer token required"});
  const user=await userFromToken(h.slice(7));
  const server=serverFor(user.id);
  const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined});
  res.on("close",()=>{void transport.close();void server.close();});
  await server.connect(transport);
  await transport.handleRequest(req,res,req.body);
 }catch(e){if(!res.headersSent)res.status(401).json({error:e instanceof Error?e.message:"MCP request failed"});}
}
