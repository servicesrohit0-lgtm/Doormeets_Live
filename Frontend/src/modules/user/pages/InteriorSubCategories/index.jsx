import React, { useState, useEffect } from "react";
import { useNavigate, useParams, useLocation } from "react-router-dom";
import { motion } from "framer-motion";
import { FiArrowLeft, FiSearch, FiHeart, FiUser, FiChevronRight } from "react-icons/fi";
import { publicCatalogService } from "../../../../services/catalogService";
import LogoLoader from "../../../../components/common/LogoLoader";
import BottomNav from "../../components/layout/BottomNav";

// Interior page -> (this page: the sub-categories of one category) -> /user/category/:slug
// Same look as "Service Categories" (/user/interior-categories), but the cards are the
// sub-categories the admin created under the chosen category.

const toAssetUrl = (url) => {
  if (!url) return "";
  const clean = String(url).replace("/api/upload", "/upload");
  if (clean.startsWith("http") || clean.startsWith("data:")) return clean;
  const base = (import.meta.env.VITE_API_BASE_URL || "http://localhost:5000").replace(/\/api$/, "");
  return `${base}${clean.startsWith("/") ? "" : "/"}${clean}`;
};

const InteriorSubCategories = () => {
  const navigate = useNavigate();
  const { slug } = useParams();
  const location = useLocation();
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState(location.state?.category || null);
  const [subCategories, setSubCategories] = useState([]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        setLoading(true);
        let cat = location.state?.category && (location.state.category.slug === slug || location.state.category.id === slug)
          ? location.state.category
          : null;
        if (!cat) {
          const zoneId = localStorage.getItem("user_zone_id");
          const res = await publicCatalogService.getInteriorStorefront(zoneId);
          cat = (res?.data?.categories || []).find((c) => c.slug === slug || c.id === slug) || null;
        }
        if (!alive) return;
        if (!cat) {
          navigate(`/user/category/${slug}`, { replace: true, state: { isImageConsultant: true } });
          return;
        }
        setCategory(cat);

        const catId = cat.id || cat._id;
        const subRes = await publicCatalogService.getSubCategories({ categoryId: catId });
        const subs = subRes?.success && Array.isArray(subRes.subCategories) ? subRes.subCategories : [];
        if (!alive) return;
        // Nothing to choose from -> go straight to the category page like before.
        if (subs.length === 0) {
          navigate(`/user/category/${cat.slug || slug}`, { replace: true, state: { category: cat, isImageConsultant: true } });
          return;
        }
        setSubCategories(subs);
      } catch {
        if (alive) navigate(`/user/category/${slug}`, { replace: true, state: { isImageConsultant: true } });
      } finally {
        if (alive) setLoading(false);
      }
    };
    load();
    return () => { alive = false; };
  }, [slug]); // eslint-disable-line react-hooks/exhaustive-deps

  const openSub = (sub) => {
    navigate(`/user/category/${category?.slug || slug}?sub=${sub.id}`, {
      state: { category, isImageConsultant: true, subCategoryId: sub.id },
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <LogoLoader />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white pb-28 font-sans antialiased select-none">
      <div className="sticky top-0 z-30 bg-white border-b border-gray-100 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(-1)} className="p-1 -ml-1 text-gray-800 hover:opacity-70 transition-opacity">
            <FiArrowLeft className="w-5 h-5" />
          </button>
          <img 
            src="/cleaning-expert-logo.png" 
            alt="Doormeets" 
            onClick={() => navigate('/user/home')}
            className="w-8 h-8 rounded-xl object-cover shadow-xs cursor-pointer active:scale-95 transition-all" 
          />
        </div>
        <div className="flex items-center gap-3 text-gray-700">
          <button onClick={() => navigate("/user/home")} className="hover:opacity-70 transition-opacity"><FiSearch className="w-5 h-5" /></button>
          <button onClick={() => navigate("/user/cart")} className="hover:opacity-70 transition-opacity"><FiHeart className="w-5 h-5" /></button>
          <button onClick={() => navigate("/user/account")} className="hover:opacity-70 transition-opacity"><FiUser className="w-5 h-5" /></button>
        </div>
      </div>

      <div className="px-4 pt-5 pb-4">
        <h1 className="text-2xl font-extrabold font-serif text-[#0F2444] tracking-tight leading-tight">
          {category?.title || "Categories"}
        </h1>
        <p className="text-[11px] text-gray-500 mt-1 font-normal">
          {category?.description || "Pick what you want to explore."}
        </p>
      </div>

      <div className="px-3 sm:px-4 grid grid-cols-2 md:grid-cols-3 gap-3">
        {subCategories.map((sub) => {
          const img = toAssetUrl(sub.imageUrl || sub.iconUrl);
          return (
            <motion.div
              key={sub.id}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => openSub(sub)}
              className="group bg-white rounded-2xl overflow-hidden border border-gray-100 shadow-xs hover:shadow-md transition-all duration-200 cursor-pointer flex flex-col"
            >
              <div className="aspect-[4/3] w-full overflow-hidden bg-gray-100 flex items-center justify-center">
                {img ? (
                  <img src={img} alt={sub.title} loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                ) : (
                  <span className="text-3xl font-black text-gray-300">{String(sub.title || "?").charAt(0).toUpperCase()}</span>
                )}
              </div>
              <div className="p-2.5 sm:p-3 flex items-center justify-between gap-1.5 bg-white flex-1">
                <div className="min-w-0 flex-1">
                  <h3 className="font-bold text-[#0F2444] text-[11px] sm:text-xs md:text-sm leading-tight">{sub.title}</h3>
                  {sub.description && (
                    <p className="text-[9.5px] sm:text-[10.5px] text-gray-500 mt-0.5 line-clamp-2 leading-tight">{sub.description}</p>
                  )}
                </div>
                <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-[#F0F4F8] flex items-center justify-center shrink-0 ml-1 text-[#0F2444]">
                  <FiChevronRight className="w-3.5 h-3.5" />
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

      <BottomNav />
    </div>
  );
};

export default InteriorSubCategories;
