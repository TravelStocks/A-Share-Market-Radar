// Keep the bundled historical tape offline and decode a stock the first
// time a chart requests it. Enumerating codes does not read the tape.
function localTape(data){
 if(!data)return null;
 function unpack(encoded){
   const bytes=atob(encoded),rows=[];
   let pos=0,second=0,cents=0;
   function uint(){
     let n=0,scale=1,b;
     do{
       if(pos>=bytes.length||scale>2**28)throw Error('内置分笔数据异常');
       b=bytes.charCodeAt(pos++);n+=(b&127)*scale;scale*=128
     }while(b&128);
     return n
   }
   while(pos<bytes.length){
     second+=uint();
     const v=uint();
     cents+=v%2?-(v+1)/2:v/2;
     rows.push([second,cents/100])
   }
   return rows
 }
 const stocks=data.stocks;
 for(const code of Object.keys(stocks)){
   const packed=stocks[code];
   if(typeof packed!=='string')continue;
   Object.defineProperty(stocks,code,{enumerable:true,configurable:true,get(){
     const rows=unpack(packed);
     Object.defineProperty(stocks,code,{value:rows,enumerable:true,configurable:true,writable:true});
     return rows
   }})
 }
 return data
}
