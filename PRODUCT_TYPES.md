# GreenFarm: product types

A category is too broad to say how something is sold. Dairy & Eggs holds eggs, sold by the tray, and milk, sold by the bottle. A **product type** says what a product is, and the form then offers the units and sizes that suit it.

- **Sellers and GreenFarm staff** choose the type in the product form, or accept the one suggested from the name.
- **Customers** see the same shop as before, with clearer options such as "Carton of 12 × 500ml bottles".
- **Administrators** manage the list under **Catalogue → Product Types**.

It builds on [selling options](PRODUCT_SELLING_OPTIONS.md) and works with [pre-orders](PRE_ORDERS.md). There is no new package and no data migration.

## How products are organised

Category → subcategory → product type → selling options

| Level | Example | How many are built in |
| --- | --- | --- |
| Category | Dairy & Eggs | 11, unchanged |
| Subcategory | Dairy & Eggs, Cooking Oils & Fats | 24 |
| Product type | Eggs, Liquid milk | 89, and "Something else" in every subcategory |

A product stores only its type (`productType`). The type says the subcategory, so the two can't disagree. The shop still browses by category.

## The rules

| Rule | Where it is checked |
| --- | --- |
| Recommended units come first. Any other unit that makes sense can be used | `PackageFields.tsx` |
| The **kind of size** is enforced: weight, volume or number of pieces. Eggs can't be sold by the litre | `services/productTypes.ts` `misfit` |
| A new product with selling options needs a type, when its category has subcategories | `chooseType` |
| A type must belong to the product's category | `chooseType` |
| A new or resized bag, sack, basket, crate, container or gallon needs a size, a number of items, or small, medium or large | `checkOptionsForType` |
| GreenFarm never fills in a weight. A gallon is never assumed to be a fixed number of litres | `config/sellingUnits.ts` `unstandardUnits` |
| "Something else" accepts every unit and can't be changed, so no product is ever blocked | `productTypeController.ts` |

The server checks all of them again, whatever the browser sends.

## The product form

A seller adds a product in four steps, one on the screen at a time: **Product**, **Photo**, **Prices**, **Check**. A step opens when the one before it is complete, and the phone's Back button returns to the previous one. A saved product opens at any step and can be saved from all of them. GreenFarm's own form stays on one page. Every answer is in view as a button, with a line saying what to do, and each of the seller's steps has a short "What to do" beside it (above it on phones). Both use the same fields:

1. The seller types a name. `recognise` compares whole words with the list, including local names such as kontomire and pona. More words win ("rice flour" is flour), then the last one ("milk chocolate" is chocolate).
2. "This looks like Rice" appears with **Use this**. Nothing is chosen until the seller presses it. It is a guess: "Rice cooker" looks like rice too. If another type is chosen that the name says nothing about ("Fresh tomatoes" as Rice), the form says so on the first and last step. It never stops the seller.
3. The seller taps the category, then the product type (shown under its subcategory), and later the **Package or unit** (bag, bottle, kilogram), **Measured in** (kilograms, litres, number of items inside) and **Size** (25 kg). Recommended packages and the product's usual sizes come first. Units the server would refuse are left out.
   - The measurement follows the package, so choosing a bag of rice already says kilograms.
   - A size that isn't there can be typed in the box under the others. Where a size isn't needed, it can be left as "Not said".
4. **Usual sizes** are buttons that fill in an option (25kg bag, tray of 30 eggs). They never fill in a price or stock.
   Each size then asks for its price, availability and stock. The extras (old price, name, SKU, stop selling) come last. Only a saved option's package and size wait behind **Change size**, and they open by themselves when something in them is wrong.
5. **Measured in** also says how a container's size is given:

| Choice | Example | Fields | Label |
| --- | --- | --- | --- |
| Kilograms, grams, litres or millilitres | A bag of 25kg | `packageQuantity`, `measurementUnit` | 25kg bag |
| Number of items inside | 12 bottles of 500ml | `itemCount`, `itemUnit`, and the size of each | Carton of 12 × 500ml bottles |
| Small, medium or large | A small basket | `sizeName` | Small basket |
| No size | One tuber | None | Tuber |

Changing the category or type never clears an option. One that no longer suits the product says why, with a button to clear its unit and size, or to stop selling it if it was saved before. Saved options are never deleted.

The sizes listed first are the type's examples, which administrators manage on the Product Types page. The round sizes after them are in `frontend/src/utils/packageSizes.ts`.

## Products from before types existed

- They keep selling. Changing the price, stock or pre-order never asks for a type.
- The API's older format, with one `price`, `unit` and `stock` and no `variants`, still creates a product without a type. Both forms send `variants`.
- Their form suggests one. Adding it the first time doesn't send a listing back for review. Changing it later does.
- A saved option keeps its wording. Only changing its size gives it a new suggested name.

## Finding your way in Seller Center

- **Home** (called Overview before) starts with what sellers come to do: add a product, update stock, change a price, see orders.
- On phones and tablets, a bar at the bottom opens Home, Products, Add and Orders. **More** opens the full menu.
- Inventory is now called **Stock**. Addresses didn't change, so saved links still work.
- On the Products page, **Change price** opens a product at its prices. The category, stock and sort boxes appear once a seller has more than 10 products.

## The category menus

Shoppers browse the same list. The header's row of links (see HEADER_NAVIGATION.md) names every active main category, and each has a wide drop-down: a grid with a column per subcategory (its name as a heading, its product types under it), or the product types of its one subcategory spread across the columns, with "View all" on top. The All Categories panel that did this on computers until 22 December 2026 was replaced by that row. In the tablet menu (the ☰ button) and the phone's Categories tab, a category opens to show its subcategories, and a subcategory opens to show its product types.

| Address | Lists |
| --- | --- |
| `/category/grains-cereals-legumes` | The whole main category |
| `/category/grains-cereals-legumes?subcategory=rice-grains` | One subcategory |
| `/category/grains-cereals-legumes?type=rice` | One product type |

- Where a main category has only one subcategory, the menus show its product types directly.
- The counts in the tablet and phone menus are exactly what each page lists (`GET /api/categories` and `GET /api/product-types/summary`).
- Products without a type are found by their names, using the type's words. They are not changed. One whose name isn't recognised only appears in its main category, until it is given a type.
- "Something else" is for sellers and isn't in the menu.
- If the product types can't be loaded, the menus still list the main categories.

## Managing the list

- The built-in list is in `backend/config/productTypes.ts`. A change made on the Product Types page is stored in the `ProductType` collection, or on the `Category` record for a subcategory, and laid over it. Nothing has to be set up in a new database.
- Codes are permanent, because products store them. Names can change.
- Nothing is deleted. A type that is switched off stays on the products that have it, and can't be chosen for new ones.
- It needs the `categories:manage` permission. Every change is in the audit log.

## Code map

| File | Purpose |
| --- | --- |
| `backend/config/productTypes.ts` | The built-in subcategories and types |
| `backend/models/ProductType.ts` | Types that administrators added or changed |
| `backend/services/productTypes.ts` | Chooses a product's type and checks its options against it |
| `backend/controllers/productTypeController.ts` | `GET /api/product-types` for forms, and `/api/admin/product-types` to manage the list |
| `backend/services/variants.ts`, `backend/models/productOptions.ts` | Packs, size names, labels, and telling options apart |
| `frontend/src/utils/productTypes.ts` | Recognising a product, and the browser's copy of the rules |
| `frontend/src/utils/categoryMenu.ts` | Joins the categories and product types into the menu's list |
| `frontend/src/components/navbar/CategoryNav.tsx`, `CategoryAccordion.tsx` | The header's row of links with its drop-downs, and the tablet menu |
| `frontend/src/pages/Categories.tsx` | The Categories page (/categories), opened by the phone's Categories tab: a rail of categories and a picture tile per product type |
| `frontend/src/utils/packageSizes.ts` | The sizes and measurements offered to choose from |
| `frontend/src/utils/optionForm.ts` | What is typed, checked and sent |
| `frontend/src/components/admin/ProductTypePicker.tsx` | The suggestion, subcategory and type fields |
| `frontend/src/components/admin/PackageFields.tsx` | The unit and size fields |
| `frontend/src/pages/seller/lib/productSteps.ts`, `ProductSteps.tsx` | The steps of the seller's form, its step bar and the check at the end |
| `frontend/src/pages/seller/QuickTasks.tsx` | The tasks at the top of a seller's Home |
| `frontend/src/pages/admin/AdminProductTypes.tsx` | The Product Types page |

The label, identity and suitability rules exist twice: in the browser, to show mistakes before saving, and on the server, which decides. Change both together.

## Security and speed

- Sellers can read the list and never change it. A seller reaches only their own products.
- The type isn't sent to shoppers.
- The form loads the list in one request, and recognition makes no requests.
- Changing the price or stock of a product without a type reads nothing extra.

## Tests

- `backend/tests/product-types.test.ts`: the list itself, every rule through the real API, administrators' changes, seller isolation, pre-orders, and a nested pack from shop to order.
- `frontend/tests/product-types.test.ts`: recognition, labels, the form's checks and what it sends.
- `frontend/tests/product-steps.test.ts`: when each step opens, and what the phone's bar shows.

Run them with `npm test` in each folder. They use a temporary database, never the real one.

## Before and after release

1. Release the backend and frontend together, as a push to `main` does.
2. Afterwards, sellers with the form already open must reload it before adding a new product. The server's message says so.
3. To go back, deploy the previous version. Products keep working: the older version ignores the new fields, and an option's name is stored as text.
