import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseDeerfield,parseLawrenceville,parsePeddie,parseElevate,classify} from '../src/providers.mjs';
import {parseMenu,loadMenu,localTime} from '../src/menu.mjs';
const read=name=>readFileSync(new URL('./providers/'+name,import.meta.url),'utf8');
const fixture=name=>JSON.parse(read(name));
const items=(menu,group)=>menu.groups.find(g=>g.name===group)?.items||[];
test('Groton metadata identifies entree and splits bundled sides, skipping vegetarian and soup',()=>{
 const menu=parseMenu(fixture('groton-lunch.json'),'lunch','2026-10-06','groton');
 assert.deepEqual(items(menu,'Entrée'),['Beef Taco Bar w/ Soft Flour Tortillas']);
 assert.deepEqual(items(menu,'Sides'),['Sazon Rice','Steamed Corn','Roasted Cauliflower']);
 assert.ok(!JSON.stringify(menu.groups).includes('Lentil Soup'));
 const dinner=parseMenu(fixture('groton-dinner.json'),'dinner','2026-10-06','groton');assert.deepEqual(items(dinner,'Entrée'),['BBQ Beef Brisket']);assert.ok(items(dinner,'Sides').includes('Mac n Cheese'));
});
test('Cate identifies taco meat rather than first tortilla, removes toppings and alternatives',()=>{
 const lunch=parseMenu(fixture('cate-lunch.json'),'lunch','2026-10-06','cate');assert.deepEqual(items(lunch,'Entrée'),['Pork Taco Meat']);
 assert.ok(!JSON.stringify(lunch.groups).includes('Vegetable Taco Filling'));assert.ok(!JSON.stringify(lunch.groups).includes('Cilantro'));
 const dinner=parseMenu(fixture('cate-dinner.json'),'dinner','2026-10-06','cate');assert.deepEqual(items(dinner,'Entrée'),['Chicken Cheddar Quesadilla']);assert.ok(items(dinner,'Sides').includes('Mexican Rice'));
});
test('Lawrenceville exact daily headings, two actual dinner entrees, no stale date fallback',()=>{
 const html=read('lawrenceville.html');assert.deepEqual(items(parseLawrenceville(html,'dinner','2026-10-06'),'Entrée'),['Carolina Baby Back Ribs','Blackened Roasted Catfish']);
 assert.deepEqual(items(parseLawrenceville(html,'lunch','2026-10-06'),'Sides'),['Herb Roasted Potatoes','Roasted Brussel Sprouts']);
 assert.equal(parseLawrenceville(html,'dinner','2026-10-10').available,false);assert.equal(parseLawrenceville(html,'dinner','2027-10-06').available,false);
});
test('Deerfield handles singleton categories and grouped bread without condiments or allergens',()=>{
 const html=read('deerfield.html');const lunch=parseDeerfield(html,'lunch','2026-10-06');assert.deepEqual(items(lunch,'Entrée'),['Caprese Chicken Breast']);assert.deepEqual(items(lunch,'Sides'),['Potato Chips']);
 const dinner=parseDeerfield(html,'dinner','2026-10-06');assert.deepEqual(items(dinner,'Sides'),['Coconut Rice','Broccoli','Coconut Bread']);assert.ok(!JSON.stringify(dinner).includes('Allergens'));
 assert.equal(parseDeerfield(html,'dinner','2026-11-06').available,false);
});
test('Peddie distinguishes closed meals and reads full descriptions, not list excerpts',()=>{
 const data=fixture('peddie.json');assert.equal(parsePeddie(data,'lunch','2026-10-06').closed,true);
 const dinner=parsePeddie(data,'dinner','2026-10-06');assert.deepEqual(items(dinner,'Entrée'),['Chicken with Hearty Vegetable Gravy','Fried Flounder']);assert.deepEqual(items(dinner,'Dessert'),['Pudding']);assert.ok(!JSON.stringify(dinner.groups).includes('Tofu'));
 const tomorrow=parsePeddie(data,'dinner','2026-10-07');assert.deepEqual(items(tomorrow,'Entrée'),['Spaghetti with Mussels','Grilled Chipotle Chicken']);
 assert.equal(parsePeddie(data,'dinner','2026-11-06').available,false);
});
test('Elevate exact main station and date excludes soups, alternatives and ingredient toppings',()=>{
 for(const id of ['andover','taft'])for(const meal of ['lunch','dinner'])for(const date of ['2026-10-05','2026-10-06','2026-10-07']){
  const menu=parseElevate(fixture(`${id}-${meal}-${date}.json`),id,meal,date);assert.ok(items(menu,'Entrée').length,`${id} ${meal} ${date}`);
  assert.ok(!JSON.stringify(menu.groups).match(/Chicken Noodle Soup|Plant-Based|Gumbo/));
 }
 assert.deepEqual(items(parseElevate(fixture('taft-lunch-2026-10-06.json'),'taft','lunch','2026-10-06'),'Entrée'),['Hoisin-Mango Pork Ribs']);
 assert.equal(parseElevate(fixture('taft-lunch-2026-10-06.json'),'taft','lunch','2026-10-07').available,false);
 assert.throws(()=>parseElevate({errors:[{}]},'taft','lunch','2026-10-06'));
});
test('classification avoids meat sauces and shepherd pie dessert confusion, keeps herb-seasoned rice',()=>{
 assert.deepEqual(classify(["Country Shepherd's Pie",'Beef Gravy','Cilantro Lime Rice']),[{name:'Entrée',items:["Country Shepherd's Pie"]},{name:'Sides',items:['Cilantro Lime Rice']}]);
 assert.equal(localTime(new Date('2026-10-07T01:00:00Z'),'America/Los_Angeles').minutes,1080);
});
test('external request uses correct meal/date and catches unavailable feeds',async()=>{
 let url;
 const menu=await loadMenu('dinner','2026-10-06',async u=>{url=u;return Response.json(fixture('taft-dinner-2026-10-06.json'))},'taft');
 const variables=JSON.parse(new URL(url).searchParams.get('variables'));assert.equal(variables.mealPeriod,16);assert.equal(variables.date,'2026-10-06');assert.ok(menu.available);
 await assert.rejects(loadMenu('dinner','2026-10-06',async()=>new Response('',{status:503}),'deerfield'));
});

test('Paresky restores a named burger meal only with its roll and no visible main', () => {
 const date = '2026-12-14';
 const main = (extras, roll = true, hidden = false) => {
  const rows = [
   ['Cheeseburger',true,hidden], ['Lettuce',true], ...(roll ? [['Hamburger Roll',true]] : []),
   ...extras.map(name=>[name,false]),
  ];
  const products = rows.map(([name, ingredient, hide],i)=>({name,sku:String(i),attributes:[
   {name:'ingredient_item',value:ingredient?'yes':'no'},
   {name:'is_hide_from_web_menu',value:hide?'yes':'no'},
  ]}));
  const stations = [{id:230457,skus:{simple:products.map(p=>p.sku)}}];
  const data = {data:{getLocationRecipes:{locationRecipesMap:{dateSkuMap:[{date,stations}]},products:{items:products}}}};
  return items(parseElevate(data,'andover','dinner',date),'Entrée');
 };
 assert.deepEqual(main(['French Fries']), ['Cheeseburger']);
 assert.deepEqual(main(['French Fries'],false), []);
 assert.deepEqual(main(['French Fries'],true,true), []);
 assert.deepEqual(main(['Carne Asada']), ['Carne Asada']);
});

test('Meatless alternatives and toppings do not displace a main or become dessert', () => {
 assert.deepEqual(classify(["Vegetable Shepherd's Pie", "Beef Shepherd's Pie", 'Vegan Grilled Cheese',
  'Black Bean Patty','Lentil Sloppy Joe','Cauliflower Wrap','Steamed Rice','Cookies']),
  [{name:'Entrée',items:["Beef Shepherd's Pie"]},{name:'Sides',items:['Steamed Rice']},{name:'Dessert',items:['Cookies']}]);
 const date='2026-12-16';
 const events=[{title:'Lunch',start_date:date+' 11:30:00',description:'Grilled Cheese<br>Rice-GF<br>Pasta/Marinara/Rice<br>Vegan Grilled Cheese'}];
 assert.deepEqual(items(parsePeddie({events},'lunch',date),'Entrée'),['Grilled Cheese']);
});

test('Lawrenceville supports heading-styled meals, banquet courses and closures', () => {
 const rows=['Lunch','Soup: Potato','Italian Beef Sandwich','Tortellini','Onion Rings','Carrots',
  'Dinner','Tossed Caesar Salad','Grilled Steaks','Seared Chicken Breast','Ravioli with Pesto','Roasted Potatoes','Green Beans','Dessert'];
 const html='<h2>Tuesday, December 15</h2>'+rows.map(x=>'<h3>'+x+'</h3>').join('')+
   '<h2>Wednesday, December 16</h2><h3>Dinner</h3><p>Closed</p>';
 const lunch=parseLawrenceville(html,'lunch','2026-12-15');
 const dinner=parseLawrenceville(html,'dinner','2026-12-15');
 assert.deepEqual(items(lunch,'Entrée'),['Italian Beef Sandwich']);
 assert.deepEqual(items(lunch,'Sides'),['Onion Rings','Carrots']);
 assert.deepEqual(items(dinner,'Entrée'),['Grilled Steaks','Seared Chicken Breast']);
 assert.deepEqual(items(dinner,'Sides'),['Roasted Potatoes','Green Beans']);
 assert.equal(parseLawrenceville(html,'dinner','2026-12-16').closed,true);
});
