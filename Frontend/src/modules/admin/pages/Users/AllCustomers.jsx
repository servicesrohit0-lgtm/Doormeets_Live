import React from 'react';
import PeopleList from './PeopleList';

/**
 * Admin > User Management > All Customers.
 * People who have had at least one job completed. The same screen as All Users, plus what they
 * have booked and spent.
 */
const AllCustomers = () => <PeopleList segment="customers" />;

export default AllCustomers;
