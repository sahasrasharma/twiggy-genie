import { prisma } from "./db.js";
export class GuardrailError extends Error {}
export function allowedByDiet(diet:string,vegType:string,jain:boolean){
  if(diet==="veg") return vegType==="veg";
  if(diet==="jain") return vegType==="veg" && jain;
  if(diet==="eggetarian") return vegType!=="nonveg";
  return ["veg","egg","nonveg"].includes(vegType);
}
export async function assertDishAllowed(userId:string,dishId:string){
  const [user,dish]=await Promise.all([
    prisma.user.findUnique({where:{id:userId}}),
    prisma.dish.findUnique({where:{id:dishId},include:{restaurant:true}})
  ]);
  if(!user || !dish) throw new GuardrailError("User or dish not found");
  if(!allowedByDiet(user.diet,dish.vegType,dish.jainFriendly)) throw new GuardrailError(`Diet restriction: ${dish.name} is not allowed for ${user.diet}`);
  const allergens=user.allergens.map(x=>x.toLowerCase());
  const hit=dish.allergens.map(x=>x.toLowerCase()).find(x=>allergens.includes(x));
  if(hit) throw new GuardrailError(`Allergen restriction: ${dish.name} contains ${hit}`);
  if(!dish.restaurant.isOpen) throw new GuardrailError("This restaurant is closed and cannot accept orders");
  return dish;
}
export async function validateCart(userId:string){
  const cart=await prisma.cart.findUnique({where:{userId},include:{items:{include:{dish:{include:{restaurant:true}}}}}});
  if(!cart || cart.items.length===0) throw new GuardrailError("Cart is empty");
  let total=0;
  for(const item of cart.items){
    const dish=await assertDishAllowed(userId,item.dishId);
    total+=dish.price*item.quantity;
  }
  return {cart,total};
}
