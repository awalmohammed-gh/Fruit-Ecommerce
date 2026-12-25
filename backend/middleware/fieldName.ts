// Error messages name fields the way the form shows them ("Full name"), never by their code name ("fullName").
const NAMES: Record<string, string> = {
  fullName: "Full name",
  addressLine1: "Address line 1",
  addressLine2: "Address line 2",
  digitalAddress: "Digital address",
  originalPrice: "Original price",
  seoTitle: "Search title",
  seoDescription: "Search description",
  seoImage: "Sharing image",
  productId: "Product",
  partnerId: "Delivery partner",
  addressId: "Delivery address",
  dateOfBirth: "Date of birth",
  currentPassword: "Current password",
  newPassword: "New password",
  confirmPassword: "Password confirmation",
  idType: "ID type",
  idNumber: "ID number",
  emergencyContactName: "Emergency contact name",
  emergencyContactPhone: "Emergency contact phone",
  vehicleRegistration: "Vehicle registration",
  licenseNumber: "Licence number",
  deliveryInstructions: "Delivery instructions",
  ctaText: "Button text",
  ctaLink: "Button link",
  minPrice: "Lowest price",
  maxPrice: "Highest price",
  from: "Start date",
  to: "End date",
  // Seller Center application (Phase B).
  // Brand advertising.
  company: "Company name",
  contactName: "Contact name",
  alt: "Words for the picture",
  when: "When",
  receivedOn: "Day the money arrived",
  slug: "Shop address",
  whatsapp: "WhatsApp number",
  pickupNotes: "Pickup directions",
  registrationNumber: "Registration number",
};

/** "fullName" -> "Full name", "Order ID" -> "Order ID". */
export function fieldName(key: string) {
  if (NAMES[key]) return NAMES[key];
  if (/\s/.test(key)) return key; // Already a label people read.
  const words = key
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The thing an ID points at, for "We couldn't find that order": "Order ID" -> "order", "productId" -> "product". */
export function thingName(label: string) {
  const name = fieldName(label).replace(/\s*\bID$/i, "");
  return /^[A-Z]{2}/.test(name)
    ? name
    : name.charAt(0).toLowerCase() + name.slice(1);
}
