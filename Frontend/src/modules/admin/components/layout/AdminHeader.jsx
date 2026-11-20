import { useState, useEffect } from 'react';
import { FiMenu, FiBell, FiLogOut } from 'react-icons/fi';
import { useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import Button from '../Button';
import NotificationWindow from './NotificationWindow';
import { adminAuthService } from '../../../../services/authService';

const AdminHeader = ({ onMenuClick, isCollapsed, panelMode, onTogglePanelMode }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [showNotifications, setShowNotifications] = useState(false);

  const handleLogout = async () => {
    try {
      await adminAuthService.logout();
      toast.success('Logged out successfully');
      navigate('/admin/login');
    } catch (error) {
      console.error('Logout error:', error);
      // Even if API call fails, clear local storage and redirect
      localStorage.removeItem('accessToken');
      localStorage.removeItem('refreshToken');
      localStorage.removeItem('adminData');
      toast.success('Logged out successfully');
      navigate('/admin/login');
    }
  };

  const toggleNotifications = () => {
    setShowNotifications(!showNotifications);
  };

  // Get page info from pathname
  const getPageInfo = (pathname) => {
    const mappings = [
      { path: '/admin/website/hero', title: 'Hero Banner', description: 'Configure homepage content, banners and action links' },
      { path: '/admin/website/about', title: 'About Us Page', description: 'Configure company information, key highlights and stats' },
      { path: '/admin/website/services', title: 'Showcase Services', description: 'Manage home services shown on the public landing page' },
      { path: '/admin/website/faqs', title: 'FAQ Manager', description: 'Manage frequently asked questions and user guidelines' },
      { path: '/admin/website/blogs', title: 'Blog Articles', description: 'Publish and configure marketing blogs' },
      { path: '/admin/website/inquiries', title: 'Contact Inquiries', description: 'Manage contact forms submitted on the landing page' },
      { path: '/admin/website/seo', title: 'SEO & Configurations', description: 'Configure search tags, title, logo and support contacts' },
      { path: '/admin/dashboard', title: 'Dashboard', description: "Welcome back! Here's your business overview." },
      { path: '/admin/users/all', title: 'All Users', description: 'People support still has to win over — no completed job yet' },
      { path: '/admin/users/search-details', title: 'Search Details', description: 'Find a user or vendor by phone and review bookings and support logs' },
      { path: '/admin/users/customers', title: 'All Customers', description: 'People who have had at least one job completed' },
      { path: '/admin/users/call-plan', title: "Today's Calls", description: 'Who to ring today, and what is planned for other days' },
      { path: '/admin/users/ivr', title: 'Agent Numbers', description: 'The agents, their phone numbers and the people pointed at each one' },
      { path: '/admin/settings/crm-logs', title: 'CRM Logs', description: 'Every call support made and every support detail they changed' },
      { path: '/admin/users/bookings', title: 'User Bookings', description: 'Track customer booking history' },
      { path: '/admin/users/analytics', title: 'User Analytics', description: 'Analyze customer behavior and growth' },
      { path: '/admin/users/transactions', title: 'User Transactions', description: 'Monitor customer financial transactions' },
      { path: '/admin/users/referrals', title: 'Referral Settings', description: 'Configure referral reward settings and view referral statistics' },
      { path: '/admin/users', title: 'Users', description: 'Manage platform customers and their activity' },
      { path: '/admin/vendors/all', title: 'All Vendors', description: 'Manage platform vendors and their activity' },
      { path: '/admin/vendors/signups', title: 'Signup Vendors', description: 'Vendors who signed up but have not completed a job yet' },
      { path: '/admin/vendors/active', title: 'Active Vendors', description: 'Vendors with at least one completed job' },
      { path: '/admin/vendors/analytics', title: 'Vendor Analytics', description: 'Analyze vendor growth and booking trends' },
      { path: '/admin/vendors', title: 'Vendors', description: 'Manage vendor registrations and details' },
      { path: '/admin/workers/all', title: 'All Workers', description: 'Manage platform workers and their activity' },
      { path: '/admin/workers/analytics', title: 'Worker Analytics', description: 'Analyze worker activity trends' },
      { path: '/admin/workers', title: 'Workers', description: 'Monitor and manage platform workers' },
      { path: '/admin/bookings', title: 'Bookings', description: 'Track and manage service bookings' },
      { path: '/admin/bookings/notifications', title: 'Order Notifications', description: 'Track booking alerts and updates' },
      { path: '/admin/user-categories', title: 'User Catalog', description: 'Manage platform services and categories' },
      { path: '/admin/payments/users', title: 'User Transactions', description: 'Monitor customer financial transactions' },
      { path: '/admin/payments/vendors', title: 'Vendor Transactions', description: 'Monitor vendor earnings and payouts' },
      { path: '/admin/payments/workers', title: 'Worker Payments', description: 'Monitor and manage worker earnings and payouts' },
      { path: '/admin/payments/revenue', title: 'Admin Revenue', description: 'Track platform income' },
      { path: '/admin/payments/reports', title: 'Payment Report', description: 'Analyze payment data and financial insights' },
      { path: '/admin/payments/tds', title: 'TDS', description: 'TDS withheld from vendors, booking-wise and vendor-wise' },
      { path: '/admin/payments', title: 'Payments & Settlements', description: 'Monitor transactions and revenue' },
      { path: '/admin/reports/tds', title: 'TDS Report', description: 'TDS withheld from vendors' },
      { path: '/admin/reports', title: 'Reports', description: 'Analyze platform performance with data insights' },
      { path: '/admin/notifications', title: 'Notifications', description: 'Stay updated with platform activities' },
      { path: '/admin/support', title: 'Support & Helpdesk', description: 'Centralized ticket tracking and live helpdesk for customers and vendors' },
      { path: '/admin/settings/deleted-accounts', title: 'Deleted Accounts', description: 'Review and manage deleted account requests' },
      { path: '/admin/settings/financial', title: 'Financial Info', description: 'Platform financial and tax configurations' },
      { path: '/admin/settings/credits', title: 'Credit Packages', description: 'Manage platform credit packages' },
      { path: '/admin/settings/levels', title: 'Level Settings', description: 'Configure vendor and partner level rules' },
      { path: '/admin/settings', title: 'Settings', description: 'Configure platform preferences' },
      // Plans are switched off for now
      // { path: '/admin/plans', title: 'Subscription Plans', description: 'Manage service subscription plans' },
      { path: '/admin/services', title: 'Services', description: 'Manage platform service categories' },
      { path: '/admin/services', title: 'Services', description: 'Manage platform service categories' },
      { path: '/admin/settlements/pending', title: 'Pending Settlements', description: 'Review and approve vendor cash settlements' },
      { path: '/admin/settlements/withdrawals', title: 'Withdrawal Requests', description: 'Manage vendor payout requests' },
      { path: '/admin/settlements/vendors', title: 'Vendor Balances', description: 'Monitor vendor dues and credit limits' },
      { path: '/admin/settlements/history', title: 'Settlement History', description: 'View past transaction records' },
      { path: '/admin/settlements', title: 'Settlements', description: 'Manage financial settlements' },
      { path: '/admin/reviews', title: 'Reviews', description: 'Manage platform reviews and ratings' },
      { path: '/admin/scrap', title: 'Scrap Orders', description: 'Manage platform scrap collection orders' },
      { path: '/admin/vendor-subscriptions', title: 'Vendor Subscriptions', description: 'Manage vendor plans and monitor revenue' },
    ];

    const match = mappings.find(m => pathname === m.path || pathname.startsWith(m.path + '/'));

    if (match) return match;

    const path = pathname.split('/').pop() || 'dashboard';
    return {
      title: path.charAt(0).toUpperCase() + path.slice(1),
      description: `Manage your ${path} here.`
    };
  };

  const { title, description } = getPageInfo(location.pathname);

  // Notification Logic
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const fetchNotifications = async () => {
    try {
      // Import api dynamically if needed or just use fetch with auth headers
      // Since we don't have api imported, let's use adminAuthService's axios instance if available, or just fetch
      // Assuming api.js handles interceptors. Let's import api at top.
      const { default: api } = await import('../../../../services/api');
      const res = await api.get('/notifications/admin');
      if (res.data.success) {
        setNotifications(res.data.data);
        setUnreadCount(res.data.unreadCount);
      }
    } catch (error) {
      console.error('Failed to fetch notifications:', error);
    }
  };

  useEffect(() => {
    fetchNotifications();
    // Optional: Poll every 60 seconds
    const interval = setInterval(fetchNotifications, 60000);
    return () => clearInterval(interval);
  }, []);

  const handleMarkAsRead = async (id) => {
    try {
      const { default: api } = await import('../../../../services/api');
      await api.put(`/notifications/${id}/read`);
      // Optimistic update
      setNotifications(prev => prev.map(n => n._id === id ? { ...n, isRead: true } : n));
      setUnreadCount(prev => Math.max(0, prev - 1));
    } catch (error) {
      console.error('Error marking as read:', error);
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      const { default: api } = await import('../../../../services/api');
      await api.put(`/notifications/read-all`);
      setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch (error) {
      console.error('Error marking all as read:', error);
    }
  };

  const handleDelete = async (id) => {
    try {
      const { default: api } = await import('../../../../services/api');
      await api.delete(`/notifications/${id}`);
      setNotifications(prev => prev.filter(n => n._id !== id));
      // If deleted was unread, decrease count? We don't know easily without checking.
      // Ideally re-fetch or check current state
      fetchNotifications();
    } catch (error) {
      console.error('Error deleting notification:', error);
    }
  };

  return (
    <header
      className={`bg-white fixed top-0 left-0 right-0 z-30 transition-all duration-300 border-b border-gray-100 shadow-sm ${isCollapsed ? 'lg:left-[80px]' : 'lg:left-[320px]'}`}
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
      }}
    >
      <div className="flex items-center justify-between px-4 lg:px-6 py-6">
        {/* Left: Menu Button & Page Title */}
        <div className="flex items-center gap-4">
          <Button
            onClick={onMenuClick}
            variant="icon"
            className="lg:hidden text-gray-700"
            icon={FiMenu}
          />
          <div>
            <h1 className="text-2xl font-bold text-gray-800 mb-1">{title}</h1>
            <p className="text-[10px] sm:text-xs text-gray-500 font-medium">{description}</p>
          </div>
        </div>

        {/* Right: Notifications & Logout */}
        <div className="flex items-center gap-4">

          {/* Notifications */}
          <div className="relative">
            <Button
              data-notification-button
              onClick={toggleNotifications}
              variant="icon"
              className="text-gray-700"
              icon={FiBell}
            />
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 w-4 h-4 bg-red-500 rounded-full text-[10px] text-white flex items-center justify-center font-bold">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}

            <NotificationWindow
              isOpen={showNotifications}
              onClose={() => setShowNotifications(false)}
              position="right"
              notifications={notifications}
              onMarkAsRead={handleMarkAsRead}
              onMarkAllAsRead={handleMarkAllAsRead}
              onDelete={handleDelete}
            />
          </div>

          {/* Logout Button */}
          <Button
            onClick={handleLogout}
            variant="ghost"
            icon={FiLogOut}
            size="sm"
            className="text-gray-700 hover:bg-red-600 hover:text-white hover:border-red-600 border border-gray-300"
          >
            Logout
          </Button>
        </div>
      </div>
    </header>
  );
};

export default AdminHeader;

