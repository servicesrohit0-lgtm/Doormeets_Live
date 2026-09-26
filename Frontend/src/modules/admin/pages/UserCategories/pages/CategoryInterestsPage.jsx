import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { FiUsers, FiArrowLeft, FiSearch, FiMapPin, FiPhone, FiMail, FiDownload, FiExternalLink, FiCalendar, FiLayers } from "react-icons/fi";
import { toast } from "react-hot-toast";
import CardShell from "../components/CardShell";
import { categoryService } from "../../../../../services/catalogService";

const fmtDate = (d) => {
  if (!d) return "—";
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? "—" : dt.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

const mapsUrl = (u) =>
  u.lat != null && u.lng != null
    ? `https://www.google.com/maps/search/?api=1&query=${u.lat},${u.lng}`
    : u.address
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(u.address)}`
      : null;

const StatCard = ({ label, value, tone = "text-gray-900" }) => (
  <div className="bg-white border border-gray-200 rounded-xl px-4 py-3 shadow-sm">
    <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400">{label}</div>
    <div className={`text-2xl font-extrabold mt-0.5 ${tone}`}>{value}</div>
  </div>
);

const CategoryInterestsPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [allCategories, setAllCategories] = useState([]);
  const [allUsers, setAllUsers] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState(id || "all");
  const [search, setSearch] = useState("");
  const [areaFilter, setAreaFilter] = useState("all");

  useEffect(() => {
    let isMounted = true;
    (async () => {
      try {
        setLoading(true);
        const res = await categoryService.getAllInterestedUsers();
        if (!isMounted) return;

        if (res.success) {
          const cats = res.categories || [];
          const users = res.interestedUsers || [];
          setAllCategories(cats);
          setAllUsers(users);

          if (id && id !== "all") {
            const found = cats.find((c) => String(c.id) === String(id));
            if (found) {
              setSelectedCategory(String(id));
            } else {
              // If not found in the all-interests list (e.g. 0 interests so far), fetch single category
              try {
                const singleRes = await categoryService.getInterestedUsers(id);
                if (singleRes.success && singleRes.category) {
                  setAllCategories((prev) => [
                    ...prev,
                    {
                      id: String(singleRes.category.id || id),
                      title: singleRes.category.title || singleRes.categoryTitle || "Category",
                      status: singleRes.category.status,
                      interestedCount: (singleRes.interestedUsers || []).length
                    }
                  ]);
                  setAllUsers((prev) => [
                    ...prev,
                    ...(singleRes.interestedUsers || []).map((u) => ({
                      ...u,
                      categoryId: String(id),
                      categoryTitle: singleRes.category.title || singleRes.categoryTitle || "Category",
                      categoryStatus: singleRes.category.status
                    }))
                  ]);
                  setSelectedCategory(String(id));
                }
              } catch (e) {
                console.error("Single category fetch fallback error:", e);
              }
            }
          } else {
            setSelectedCategory("all");
          }
        } else {
          throw new Error(res.message || "Failed to load");
        }
      } catch (error) {
        console.error("Failed to load interested users:", error);
        toast.error(error.response?.data?.message || error.message || "Failed to load interested users");
      } finally {
        if (isMounted) setLoading(false);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [id]);

  const activeCategoryObj = useMemo(() => {
    if (!selectedCategory || selectedCategory === "all") return null;
    return allCategories.find((c) => String(c.id) === String(selectedCategory)) || null;
  }, [selectedCategory, allCategories]);

  const categoryScopedUsers = useMemo(() => {
    if (!selectedCategory || selectedCategory === "all") return allUsers;
    return allUsers.filter((u) => String(u.categoryId) === String(selectedCategory));
  }, [allUsers, selectedCategory]);

  const areaOf = (u) => u.zoneName || u.city || "Unknown";

  const areas = useMemo(() => {
    const counts = {};
    categoryScopedUsers.forEach((u) => {
      counts[areaOf(u)] = (counts[areaOf(u)] || 0) + 1;
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [categoryScopedUsers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categoryScopedUsers.filter((u) => {
      if (areaFilter !== "all" && areaOf(u) !== areaFilter) return false;
      if (!q) return true;
      return [
        u.name,
        u.phone,
        u.email,
        u.address,
        u.city,
        u.zoneName,
        u.categoryTitle
      ].some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [categoryScopedUsers, search, areaFilter]);

  const withLocation = filtered.filter((u) => u.lat != null && u.lng != null).length;

  const distinctServicesCount = useMemo(() => {
    const set = new Set(filtered.map((u) => u.categoryId).filter(Boolean));
    return set.size;
  }, [filtered]);

  const handleCategoryChange = (newCatId) => {
    setSelectedCategory(newCatId);
    setAreaFilter("all");
    if (newCatId && newCatId !== "all") {
      navigate(`/admin/user-categories/category-interests/${newCatId}`, { replace: true });
    } else {
      navigate(`/admin/user-categories/category-interests`, { replace: true });
    }
  };

  const exportCsv = () => {
    const rows = [
      ["Service", "Service Status", "User Name", "Phone", "Email", "Zone", "City", "Address", "Latitude", "Longitude", "Location source", "Registered on"]
    ];
    filtered.forEach((u) =>
      rows.push([
        u.categoryTitle || activeCategoryObj?.title || "",
        (u.categoryStatus || activeCategoryObj?.status || "").replace("_", " ").toUpperCase(),
        u.name,
        u.phone,
        u.email,
        u.zoneName,
        u.city,
        u.address,
        u.lat,
        u.lng,
        u.locationSource === "device" ? "Device location" : u.locationSource === "saved_address" ? "Saved address" : "",
        u.registeredAt ? fmtDate(u.registeredAt) : ""
      ])
    );
    const csv = rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    const prefix = activeCategoryObj ? (activeCategoryObj.title || "service").replace(/\s+/g, "-").toLowerCase() : "all-services";
    a.download = `${prefix}-interested-users.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-4">
      <CardShell
        icon={FiUsers}
        title={
          activeCategoryObj
            ? `${activeCategoryObj.title} — Interested Users`
            : "Service Interests — All Registered Users"
        }
        subtitle="Real users who tapped “I'm Interested!” on services across the platform"
        action={
          <div className="flex items-center gap-2">
            <button
              onClick={exportCsv}
              disabled={filtered.length === 0}
              className="flex items-center gap-2 px-3 py-2 border border-gray-300 rounded-xl text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40"
            >
              <FiDownload className="w-4 h-4" /> Export CSV
            </button>
            <button
              onClick={() => navigate("/admin/user-categories/home")}
              className="flex items-center gap-2 px-3 py-2 bg-blue-600 text-white rounded-xl text-sm font-semibold shadow hover:bg-blue-700"
            >
              <FiArrowLeft className="w-4 h-4" /> Back to Categories
            </button>
          </div>
        }
      >
        {loading ? (
          <div className="text-center py-12 text-gray-500 font-medium">Loading interested users...</div>
        ) : (
          <div className="space-y-4">
            {/* Stat Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <StatCard label="Total interested" value={filtered.length} tone="text-amber-600" />
              <StatCard label="Services with interest" value={selectedCategory === "all" ? distinctServicesCount : 1} tone="text-blue-600" />
              <StatCard label="Areas / zones" value={areas.length} />
              <StatCard label="With map location" value={withLocation} tone="text-emerald-600" />
            </div>

            {/* Filter Bar */}
            <div className="flex flex-col md:flex-row gap-3">
              {/* Category / Service Selector */}
              <div className="md:w-72">
                <select
                  value={selectedCategory}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                  className="w-full px-3 py-2.5 border border-gray-300 rounded-xl bg-white text-sm font-semibold text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="all">🌟 All Services ({allUsers.length})</option>
                  {allCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title} ({c.interestedCount || 0})
                    </option>
                  ))}
                </select>
              </div>

              {/* Search Bar */}
              <div className="relative flex-1">
                <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name, phone, email, service or address..."
                  className="w-full pl-9 pr-3 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Area / Zone Filter */}
              <select
                value={areaFilter}
                onChange={(e) => setAreaFilter(e.target.value)}
                className="px-3 py-2.5 border border-gray-300 rounded-xl bg-white text-sm md:w-56 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="all">All areas ({categoryScopedUsers.length})</option>
                {areas.map(([name, count]) => (
                  <option key={name} value={name}>
                    {name} ({count})
                  </option>
                ))}
              </select>
            </div>

            {/* User List Table */}
            {filtered.length === 0 ? (
              <div className="text-center py-12 text-gray-400 bg-gray-50 rounded-2xl border border-dashed border-gray-200">
                {categoryScopedUsers.length === 0
                  ? "No users have registered interest for this service yet."
                  : "No users match your search and filter criteria."}
              </div>
            ) : (
              <div className="overflow-x-auto border border-gray-100 rounded-2xl bg-white shadow-xs">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-100">
                      <th className="py-3 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider w-10">#</th>
                      <th className="py-3 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider">User</th>
                      <th className="py-3 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider">Contact</th>
                      <th className="py-3 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider">Service Interested In</th>
                      <th className="py-3 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider">Zone / City</th>
                      <th className="py-3 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider">Location</th>
                      <th className="py-3 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap">Interested On</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filtered.map((u, i) => {
                      const link = mapsUrl(u);
                      return (
                        <tr key={`${u.categoryId}_${u._id}_${i}`} className="hover:bg-gray-50 transition-colors align-top">
                          <td className="py-3 px-4 text-xs text-gray-400 font-semibold">{i + 1}</td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3">
                              <div className="h-10 w-10 rounded-full bg-blue-50 border border-blue-100 overflow-hidden flex items-center justify-center text-blue-600 font-bold shrink-0">
                                {u.profilePhoto ? (
                                  <img src={u.profilePhoto} alt={u.name} className="w-full h-full object-cover" />
                                ) : (
                                  (u.name || "?")[0].toUpperCase()
                                )}
                              </div>
                              <div>
                                <div className="font-bold text-gray-900 text-sm">{u.name || "Unnamed user"}</div>
                                <div className="text-[10px] text-gray-400 flex items-center gap-1">
                                  <FiCalendar className="w-3 h-3" /> Joined {fmtDate(u.createdAt)}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs text-gray-700 space-y-1">
                            <div className="flex items-center gap-1.5 font-medium">
                              <FiPhone className="w-3 h-3 text-gray-400" />
                              {u.phone ? (
                                <a href={`tel:${u.phone}`} className="text-blue-600 hover:underline">
                                  {u.phone}
                                </a>
                              ) : (
                                "—"
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 break-all text-gray-500">
                              <FiMail className="w-3 h-3 text-gray-400 shrink-0" />
                              {u.email ? (
                                <a href={`mailto:${u.email}`} className="hover:underline">
                                  {u.email}
                                </a>
                              ) : (
                                "—"
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <div className="space-y-1">
                              <button
                                type="button"
                                onClick={() => handleCategoryChange(u.categoryId)}
                                className="px-2 py-1 bg-amber-50 text-amber-800 rounded-lg font-bold border border-amber-200 hover:bg-amber-100 transition-colors text-left"
                                title="Click to view only this service's interests"
                              >
                                {u.categoryTitle || activeCategoryObj?.title || "Service"}
                              </button>
                              <div>
                                <span className="inline-block text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">
                                  {(u.categoryStatus || activeCategoryObj?.status || "").replace("_", " ").toUpperCase() || "COMING SOON"}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs">
                            {u.zoneName ? (
                              <span className="px-2 py-1 bg-blue-50 text-blue-700 rounded-lg font-semibold border border-blue-100">
                                {u.zoneName}
                              </span>
                            ) : (
                              <span className="text-gray-400">No zone</span>
                            )}
                            {u.city && <div className="text-gray-600 mt-1 font-medium">{u.city}</div>}
                          </td>
                          <td className="py-3 px-4 text-xs text-gray-700 max-w-xs">
                            {u.address || u.lat != null ? (
                              <div className="space-y-1">
                                {u.address && (
                                  <div className="flex items-start gap-1.5">
                                    <FiMapPin className="w-3 h-3 text-red-500 mt-0.5 shrink-0" />
                                    <span className="leading-snug">{u.address}</span>
                                  </div>
                                )}
                                {u.lat != null && u.lng != null && (
                                  <div className="text-[10px] text-gray-400 tabular-nums">
                                    {Number(u.lat).toFixed(5)}, {Number(u.lng).toFixed(5)}
                                  </div>
                                )}
                                <div className="flex items-center gap-2">
                                  {u.locationSource && (
                                    <span
                                      className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded border ${
                                        u.locationSource === "device"
                                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                          : "bg-gray-50 text-gray-500 border-gray-200"
                                      }`}
                                    >
                                      {u.locationSource === "device" ? "Device location" : "Saved address"}
                                    </span>
                                  )}
                                  {link && (
                                    <a
                                      href={link}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 text-blue-600 font-semibold hover:underline"
                                    >
                                      View on map <FiExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <span className="text-gray-400">Location not available</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <div className="text-gray-700 font-medium whitespace-nowrap">
                              {u.registeredAt ? fmtDate(u.registeredAt) : "Date not recorded"}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </CardShell>
    </div>
  );
};

export default CategoryInterestsPage;
