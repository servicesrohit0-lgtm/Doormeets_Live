import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { FiArrowLeft, FiSearch, FiHeart, FiUser, FiChevronRight } from 'react-icons/fi';
import { publicCatalogService } from '../../../../services/catalogService';
import LogoLoader from '../../../../components/common/LogoLoader';
import BottomNav from '../../components/layout/BottomNav';
import { inr, toAssetUrl } from './shared';

// Master Product (e.g. "TV Wall") -> the Products inside it. Tapping a product opens its page,
// which lists the elements it is made of.
const MasterProductPage = () => {
  const navigate = useNavigate();
  const { slug } = useParams();
  const [loading, setLoading] = useState(true);
  const [master, setMaster] = useState(null);
  const [products, setProducts] = useState([]);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setNotFound(false);
    publicCatalogService.getInteriorMasterProduct(slug)
      .then((res) => {
        if (!alive) return;
        if (res?.success) {
          setMaster(res.data.master);
          setProducts(res.data.products || []);
        } else {
          setNotFound(true);
        }
      })
      .catch(() => alive && setNotFound(true))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [slug]);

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
          <button onClick={() => navigate('/user/home')} className="hover:opacity-70 transition-opacity"><FiSearch className="w-5 h-5" /></button>
          <button onClick={() => navigate('/user/cart')} className="hover:opacity-70 transition-opacity"><FiHeart className="w-5 h-5" /></button>
          <button onClick={() => navigate('/user/account')} className="hover:opacity-70 transition-opacity"><FiUser className="w-5 h-5" /></button>
        </div>
      </div>

      {notFound || !master ? (
        <p className="px-4 pt-10 text-center text-sm text-gray-500">This collection is not available right now.</p>
      ) : (
        <>
          <div className="px-4 pt-5 pb-4">
            <h1 className="text-2xl font-extrabold font-serif text-[#0F2444] tracking-tight leading-tight">{master.title}</h1>
            {master.description && <p className="text-[11px] text-gray-500 mt-1 font-normal">{master.description}</p>}
          </div>

          {products.length === 0 ? (
            <p className="px-4 pt-6 text-center text-sm text-gray-500">No designs available yet.</p>
          ) : (
            <div className="px-2.5 sm:px-4 grid grid-cols-4 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3">
              {products.map((p) => {
                const img = toAssetUrl(p.image);
                return (
                  <motion.div
                    key={p.id}
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => navigate(`/user/interior/product/${p.id}`)}
                    className="group bg-white rounded-xl sm:rounded-2xl overflow-hidden border border-gray-100 shadow-xs hover:shadow-md transition-all duration-200 cursor-pointer flex flex-col"
                  >
                    <div className="aspect-[4/3] w-full overflow-hidden bg-gray-100 flex items-center justify-center">
                      {img ? (
                        <img src={img} alt={p.title} loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                      ) : (
                        <span className="text-xl sm:text-2xl font-black text-gray-300">{String(p.title || '?').charAt(0).toUpperCase()}</span>
                      )}
                    </div>
                    <div className="p-1.5 sm:p-2.5 flex items-center justify-between gap-1 bg-white flex-1 min-w-0">
                      <div className="min-w-0 flex-1">
                        <h3 className="font-bold text-[#0F2444] text-[9.5px] sm:text-xs md:text-sm leading-tight line-clamp-2">{p.title}</h3>
                        {p.startsAt > 0 && (
                          <p className="text-[8px] sm:text-[10px] md:text-[11px] text-gray-500 mt-0.5 leading-tight truncate">Starts at {inr(p.startsAt)}</p>
                        )}
                      </div>
                      <div className="hidden sm:flex w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-[#F0F4F8] items-center justify-center shrink-0 ml-1 text-[#0F2444]">
                        <FiChevronRight className="w-3 h-3" />
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
        </>
      )}

      <BottomNav />
    </div>
  );
};

export default MasterProductPage;
