# Quick Entry

A seller writes about a product in their own words, and the "Add product" form is filled in from it:

> Local rice, 5kg bag GH₵95, 30 bags. 25kg bag GH₵450, 10 bags.

gives the name, the category, the product type, two sizes, two prices and two stocks. The seller checks every step, adds a
photo and sends the product the usual way. Manual Entry is the form as it always was, and stays the first choice.

## How it works

1. `components/admin/QuickEntry.tsx` shows the text box. Nothing is sent while typing or on "Fill in the form".
2. `utils/quickTokens.ts` cuts the text into prices, sizes, numbers, units and words.
3. `utils/quickEntry.ts` puts them together into selling options, a name and a product type, and lists what to ask.
4. The form (`pages/seller/SellerProductForm.tsx`, or `pages/admin/AdminProductForm.tsx`) takes the result over as if it had
   been typed. Saving uses the same checks, the same address on the server and the same review as before.

Everything happens in the seller's browser, with the product types and selling units the form already loaded. There is no
AI service, no new package, no new address on the server, nothing new in the database and no extra request.

## Rules

- **Nothing is guessed.** What is missing stays empty and is marked at its field. A missing stock is empty, not zero.
- **What could mean two things is asked about.** "10 bags of rice 25kg for GH₵450": is that the price of one bag, or of ten?
- **Nothing is saved or published** by Quick Entry.
- **Nothing typed is replaced without asking.** The photo, description and storage notes are never touched.
- **No new categories or types.** An unknown product keeps its category open for the seller to choose.
- **Claims are the seller's.** "Organic" in the text doesn't turn on the certified organic label.
- **Pre-orders** are recognised ("available next month"), but their dates are always left to the seller.
- One product at a time, at most 1,000 characters (`MAX_QUICK_TEXT`). The text is only ever read as words, never run.

## Teaching it new words

- Product names come from the words of each product type: Admin, Product Types, "Words in product names".
- Units come from Admin, Selling Units.
- Spellings of kg, litres, cedis and words to skip ("fresh", "available") are lists at the top of the two `utils` files.

Add an example to `frontend/tests/quick-entry.test.ts` with every change to the reading rules.

## Limits

It reads English with Ghanaian product names and prices in cedis. It doesn't read photos, PDFs or voice notes, and it fills
in one product at a time.

## The description is optional

A product can be saved without a description, by sellers and administrators. Its page then opens at "Specifications", and
search results say "Buy <name> (<category>) online at GreenFarm". Products that have a description look as they did.
