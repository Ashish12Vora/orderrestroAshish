# OrderRestro 1.54.1

Image update + restart. **No database changes, no configuration change.** Update straight from 1.54.0.

- **Reports:** the tax report is named after the branch's tax (Sales Tax, VAT, IVA) instead of always "GST".
- **POS:** on tax-exclusive menus (for example US sales tax) the cart subtotal was labelled "tax added on bill". The tile prices and cart lines already include the tax, and the bill adds nothing more, so the label now reads "Subtotal (incl. tax)". Billing amounts did not change.
