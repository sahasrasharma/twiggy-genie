import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import type { Request, Response, NextFunction } from "express";
import { prisma } from "./db.js";
const secret = process.env.JWT_SECRET || "DEV_ONLY_CHANGE_ME";
export function signToken(userId:string){ return jwt.sign({sub:userId},secret,{expiresIn:"7d"}); }
export async function hashPassword(p:string){ return bcrypt.hash(p,12); }
export async function checkPassword(p:string,h:string){ return bcrypt.compare(p,h); }
export async function userFromToken(token:string){
  const decoded=jwt.verify(token,secret) as jwt.JwtPayload;
  if(!decoded.sub) throw new Error("Invalid token");
  const user=await prisma.user.findUnique({where:{id:String(decoded.sub)}});
  if(!user) throw new Error("Unknown user");
  return user;
}
export interface AuthedRequest extends Request { userId?:string }
export async function auth(req:AuthedRequest,res:Response,next:NextFunction){
  try {
    const raw=req.headers.authorization||"";
    if(!raw.startsWith("Bearer ")) return res.status(401).json({error:"Bearer token required"});
    const user=await userFromToken(raw.slice(7)); req.userId=user.id; next();
  } catch { return res.status(401).json({error:"Invalid or expired bearer token"}); }
}
