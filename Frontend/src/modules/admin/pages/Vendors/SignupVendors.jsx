import React from 'react';
import VendorLeads from './VendorLeads';

/**
 * Admin > Vendor Management > Signup Vendors.
 * Vendors who have signed up but have not completed a job yet: the ones support still has to bring
 * on board. They move to Active Vendors by themselves once their first booking is completed.
 */
const SignupVendors = () => <VendorLeads segment="signups" />;

export default SignupVendors;
