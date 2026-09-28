import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { FiArrowLeft, FiSearch, FiHeart, FiUser, FiChevronRight } from "react-icons/fi";
import { publicCatalogService } from "../../../../services/catalogService";
import LogoLoader from "../../../../components/common/LogoLoader";
import BottomNav from "../../components/layout/BottomNav";

const toAssetUrl = (url) => {
  if (!url) return "";
  const clean = String(url).replace("/api/upload", "/upload");
  if (clean.startsWith("http")) return clean;
  const base = (import.meta.env.VITE_API_BASE_URL || "http://localhost:5000").replace(/\/api$/, "");
  return `${base}${clean.startsWith("/") ? "" : "/"}${clean}`;
};

const fallbackCategories = [
  { id: "tv-wall", title: "TV Wall", slug: "tv-wall", description: "Make a statement in your living space.", image: "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?w=800&auto=format&fit=crop&q=80" },
  { id: "bed-back-wall", title: "Bed Back Wall", slug: "bed-back-wall", description: "Create a calming & luxurious bedroom.", image: "https://images.unsplash.com/photo-1616486338812-3dadae4b4ace?w=800&auto=format&fit=crop&q=80" },
  { id: "living-room", title: "Living Room", slug: "living-room", description: "Stylish walls for modern homes.", image: "https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=800&auto=format&fit=crop&q=80" },
  { id: "entrance", title: "Entrance", slug: "entrance", description: "Give a lasting first impression.", image: "https://images.unsplash.com/photo-1513694203232-719a280e022f?w=800&auto=format&fit=crop&q=80" },
  { id: "study", title: "Study", slug: "study", description: "A focused space, designed beautifully.", image: "https://images.unsplash.com/photo-1586023492125-27b2c045efd7?w=800&auto=format&fit=crop&q=80" },
  { id: "mandir", title: "Mandir", slug: "mandir", description: "Serene walls for your sacred space.", image: "https://images.unsplash.com/photo-1618221195710-dd6b41faaea6?w=800&auto=format&fit=crop&q=80" },
];

const AllInteriorCategories = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState([]);

  useEffect(() => {
    const fetchCategories = async () => {
      try {
        setLoading(true);
        const zoneId = localStorage.getItem("user_zone_id");
        const res = await publicCatalogService.getInteriorStorefront(zoneId);
        if (res?.success && res.data?.categories?.length > 0) {
          setCategories(res.data.categories);
        } else {
          setCategories(fallbackCategories);
        }
      } catch (err) {
        setCategories(fallbackCategories);
      } finally {
        setLoading(false);
      }
    };
    fetchCategories();
  }, []);

  const handleCategoryClick = (category) => {
    navigate(`/user/category/${category.slug || category.id}`, {
      state: { category, isImageConsultant: true },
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

      {/* HEADER */}
      <div className="sticky top-0 z-30 bg-white border-b border-gray-100 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(-1)} className="p-1 -ml-1 text-gray-800 hover:opacity-70 transition-opacity">
            <FiArrowLeft className="w-5 h-5" />
          </button>
          <img src="/cleaning-expert-logo.png" alt="Doormeets" className="h-7 w-auto object-contain" />
        </div>
        <div className="flex items-center gap-3 text-gray-700">
          <button onClick={() => navigate("/user/home")} className="hover:opacity-70 transition-opacity">
            <FiSearch className="w-5 h-5" />
          </button>
          <button onClick={() => navigate("/user/cart")} className="hover:opacity-70 transition-opacity">
            <FiHeart className="w-5 h-5" />
          </button>
          <button onClick={() => navigate("/user/account")} className="hover:opacity-70 transition-opacity">
            <FiUser className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* PAGE TITLE */}
      <div className="px-4 pt-5 pb-4 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-extrabold font-serif text-[#0F2444] tracking-tight leading-tight">
            Service Categories
          </h1>
          <p className="text-[11px] text-gray-500 mt-1 font-normal">
            Explore wall solutions for every space in your home.
          </p>
        </div>
        <div className="text-right shrink-0 ml-4">
          <p className="text-[10px] font-bold text-[#B33A35] leading-tight italic">
            Spaces<br />That Feel<br />Like You
          </p>
        </div>
      </div>

      {/* CATEGORIES 2-COLUMN GRID */}
      <div className="px-3 grid grid-cols-2 gap-3">
        {categories.map((category, idx) => {
          const img =
            toAssetUrl(category.image || category.homeIconUrl || category.bannerImage) ||
            fallbackCategories[idx % fallbackCategories.length]?.image;

          return (
            <motion.div
              key={category.id || category._id || idx}
              whileTap={{ scale: 0.97 }}
              onClick={() => handleCategoryClick(category)}
              className="group rounded-2xl overflow-hidden bg-gray-100 relative cursor-pointer shadow-sm hover:shadow-md transition-all duration-200"
              style={{ aspectRatio: "4 / 3.2" }}
            >
              <img
                src={img}
                alt={category.title}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                onError={(e) => { e.target.src = fallbackCategories[0].image; }}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-transparent" />
              <div className="absolute bottom-0 left-0 right-0 p-3 flex items-end justify-between">
                <div className="min-w-0">
                  <p className="text-white font-bold text-[12px] leading-tight">{category.title}</p>
                  {category.description && (
                    <p className="text-white/75 text-[9px] mt-0.5 leading-tight line-clamp-2">
                      {category.description}
                    </p>
                  )}
                </div>
                <div className="w-6 h-6 rounded-full bg-white/20 border border-white/40 flex items-center justify-center shrink-0 ml-2">
                  <FiChevronRight className="w-3 h-3 text-white" />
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

export default AllInteriorCategories;
