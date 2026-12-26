-- Migration 048: forget names that are only a hidden phone number.
--
-- WhatsApp sends "+91∙∙∙∙∙∙∙∙65" as the name of a number that is not saved in
-- the phone. It was stored as a saved contact and copied to the lead. New ones
-- are no longer stored (utils/contactName.js); this clears the old ones, so
-- the CRM name or the full number shows again. Real names are not touched.

DELETE FROM whatsapp_saved_contacts
 WHERE name ~ '^\s*\+?[0-9 ()-]*[∙•·●⋅․‧*…]{2,}[0-9 ()∙•·●⋅․‧*…-]*\s*$';

UPDATE leads
   SET customer_name = '', updated_at = now()
 WHERE customer_name ~ '^\s*\+?[0-9 ()-]*[∙•·●⋅․‧*…]{2,}[0-9 ()∙•·●⋅․‧*…-]*\s*$';
