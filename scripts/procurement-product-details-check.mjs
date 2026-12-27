import assert from 'node:assert/strict';
import { extractProductDetails } from '../supabase/functions/_shared/productPhoto.ts';
const page='https://www.divan.ru/product/divan-spejs-velvet-grey';
const image='https://cdn.divan.ru/product/test.jpg';
const product={ '@type':'Product',name:'Demo sofa',url:page,image,sku:'demo-grey',offers:{'@type':'Offer',price:'12345.50',priceCurrency:'RUB',url:page}};
const html=p=>'<script type="application/ld+json">'+JSON.stringify(p)+'</script>';
assert.equal(extractProductDetails(html(product),page).price,12345.5);
for(const offers of [
 {...product.offers,priceCurrency:'USD'},
 {...product.offers,'@type':'AggregateOffer',lowPrice:'100'},
 [{...product.offers},{...product.offers,price:'200'}],
 {...product.offers,url:page+'?variant=other'},
 {...product.offers,url:'https://example.invalid/product/divan-spejs-velvet-grey'},
 {...product.offers,url:'https://['},
 {...product.offers,price:'not-a-price'},
 {...product.offers,price:'0'},
]) assert.equal(extractProductDetails(html({...product,offers}),page).price,null);
assert.throws(()=>extractProductDetails(html([product,{...product,sku:'other',color:'red'}]),page));
console.log('PASS unique RUB Offer, other currency, aggregate/multiple offers, different variant, invalid/zero price, ambiguous product');
