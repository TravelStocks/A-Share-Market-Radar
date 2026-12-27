// Test only. Actual dated executions including unchanged prices, in seconds
// since midnight. Source: Tencent detail pages for 2026-12-25, verified
// against the dated page directory, sequence, open, close and full tape.
const assert=require('node:assert/strict');
const codes=['000158','002261','600410'];
const prints=[
 [35376,17.45,23.83,17.65],[35379,17.49,23.81,17.66],
 [35382,17.49,23.81,17.64],[35385,17.50,23.81,17.64],
 [35388,17.53,23.83,17.61],[35391,17.54,23.83,17.61],
 [35394,17.59,23.84,17.61],[35397,17.60,23.85,17.62],
 [35400,17.63,23.85,17.65],[35403,17.66,23.85,17.68],
 [35406,17.67,23.86,17.68],[35409,17.70,23.86,17.68],
 [35412,17.74,23.86,17.68],[35415,17.77,23.86,17.61]
];
function verified(tape){
 assert.equal(tape.day,'2026-12-25');
 return Object.fromEntries(codes.map((c,i)=>{
   const rows=prints.map(row=>[row[0],row[i+1]]);
   for(const [at,price] of rows)assert.equal(tape.stocks[c].findLast(([t])=>t<=at)[1],price);
   return [c,rows]
 }))
}
module.exports={verified,codes};
