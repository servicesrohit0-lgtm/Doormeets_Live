import React from 'react';
import VendorLeads from './VendorLeads';

/**
 * Admin > Vendor Management > Active Vendors.
 * Vendors with at least one completed job. The same screen as Signup Vendors.
 */
const ActiveVendors = () => <VendorLeads segment="active" />;

export default ActiveVendors;
