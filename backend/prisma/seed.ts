import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import fs from "node:fs";
import path from "node:path";
const prisma=new PrismaClient();
const root=path.resolve(process.cwd(),"../dataset");
async function main(){
 const restaurants=JSON.parse(fs.readFileSync(path.join(root,"restaurants.json"),"utf8"));
 const dishes=JSON.parse(fs.readFileSync(path.join(root,"dishes.json"),"utf8"));
 for(const r of restaurants){
  await prisma.restaurant.upsert({where:{id:r.id},create:{id:r.id,name:r.name,city:r.city,cuisine:r.cuisine,description:r.description,lat:r.lat,lng:r.lng,rating:r.rating,openHours:r.open_hours,isOpen:r.is_open,priceBand:r.price_band},update:{name:r.name,city:r.city,cuisine:r.cuisine,description:r.description,lat:r.lat,lng:r.lng,rating:r.rating,openHours:r.open_hours,isOpen:r.is_open,priceBand:r.price_band}});
 }
 for(let i=0;i<dishes.length;i+=200){
  for(const d of dishes.slice(i,i+200)){
   await prisma.dish.upsert({where:{id:d.id},create:{id:d.id,restaurantId:d.restaurant_id,name:d.name,vegType:d.veg_type,jainFriendly:d.jain_friendly,spiceLevel:d.spice_level,allergens:d.allergens||[],price:d.price,prepMinutes:d.prep_minutes,rating:d.rating},update:{restaurantId:d.restaurant_id,name:d.name,vegType:d.veg_type,jainFriendly:d.jain_friendly,spiceLevel:d.spice_level,allergens:d.allergens||[],price:d.price,prepMinutes:d.prep_minutes,rating:d.rating}});
  }
  console.log(`Seeded ${Math.min(i+200,dishes.length)}/${dishes.length} dishes`);
 }
 console.log(`Seed complete: ${restaurants.length} restaurants, ${dishes.length} dishes`);
}
main().catch(e=>{console.error(e);process.exit(1)}).finally(()=>prisma.$disconnect());
