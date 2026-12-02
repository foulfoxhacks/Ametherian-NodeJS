const tokenize=s=>String(s??"").toLocaleLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]+/gu)??[];
export function createSearchIndex({maxDocuments=10000,maxDocumentLength=100000,maxTotalCharacters=10000000,maxQueryLength=1000}={}){
 for(const n of [maxDocuments,maxDocumentLength,maxTotalCharacters,maxQueryLength])if(!Number.isSafeInteger(n)||n<1)throw new RangeError("invalid search bounds");
 const docs=new Map();let totalCharacters=0;
 return Object.freeze({
  add(d){
   if(!d||typeof d.id!=="string"||!d.id||typeof d.text!=="string"||(d.title!==undefined&&typeof d.title!=="string"))throw TypeError("id and text required");
   const title=d.title??"",characters=title.length+d.text.length;
   if(characters>maxDocumentLength)throw RangeError("document too large");
   const previous=docs.get(d.id),nextTotal=totalCharacters-(previous?.characters??0)+characters;
   if(!previous&&docs.size>=maxDocuments)throw RangeError("index full");
   if(nextTotal>maxTotalCharacters)throw RangeError("index character budget exceeded");
   docs.set(d.id,{title:tokenize(title),body:tokenize(d.text),characters});totalCharacters=nextTotal;
  },
  remove(id){const d=docs.get(id);if(!d)return false;totalCharacters-=d.characters;return docs.delete(id)},
  search(query,{limit=20}={}){
   if(typeof query!=="string"||query.length>maxQueryLength)throw RangeError("query too large");
   if(!Number.isSafeInteger(limit)||limit<1||limit>1000)throw RangeError("invalid limit");
   const terms=tokenize(query),out=[];
   for(const [id,d] of docs){let score=0;for(const term of terms)score+=d.title.filter(x=>x===term).length*3+d.body.filter(x=>x===term).length;if(score)out.push({id,score})}
   out.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));return Object.freeze(out.slice(0,limit).map(Object.freeze))
  },
  clear(){docs.clear();totalCharacters=0}
 })
}
