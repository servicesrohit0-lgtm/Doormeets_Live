import React from 'react';
import PeopleList from './PeopleList';

/**
 * Admin > User Management > All Users.
 * Everyone support may still have to win over: nobody has finished a job for them yet.
 * They move to All Customers by themselves once their first booking is completed.
 */
const AllUsers = () => <PeopleList segment="users" />;

export default AllUsers;
