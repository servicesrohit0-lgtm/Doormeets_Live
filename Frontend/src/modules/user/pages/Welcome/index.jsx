import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useTheme } from '../../../../context/ThemeContext';

import welcomePage from '../../../../assets/images/pages/welcomePage.png';
import welcomePage2 from '../../../../assets/images/pages/welcomePage2.png';

const slides = [
  {
    id: 1,
    image: welcomePage2,
    title: "Multiple services in one app",
    description: "Get it all done in one place! Our home service app offers multiple services for your convenience, from plumbing to cleaning, all under one roof.",
    bgColor: "#FED6DF", // Soft pink matching welcomePage2 image background
    textColor: "#B33A35" // Accent red for skip button
  },
  {
    id: 2,
    image: welcomePage,
    title: "Professional & Trusted Experts",
    description: "Certified professionals at your service. Your safety and satisfaction are our top priorities for every single job.",
    bgColor: "#FCD7D9", // Soft theme-matching background
    textColor: "#B33A35"
  }
];

const Welcome = () => {
  const navigate = useNavigate();
  const { isDark } = useTheme();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [direction, setDirection] = useState(0);
  const [isDesktop, setIsDesktop] = useState(() => window.innerWidth >= 768);

  // Handle responsive check
  React.useEffect(() => {
    const handleResize = () => {
      setIsDesktop(window.innerWidth >= 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Eagerly preload onboarding images to prevent lag
  React.useEffect(() => {
    if (isDesktop) return;
    slides.forEach((slide) => {
      const img = new Image();
      img.src = slide.image;
    });
  }, [isDesktop]);

  React.useEffect(() => {
    const hasSeen = localStorage.getItem('hasSeenWelcome') === 'true';
    if (hasSeen) {
      navigate('/user/home', { replace: true });
    }
  }, [navigate]);

  if (localStorage.getItem('hasSeenWelcome') === 'true') {
    return null;
  }

  const handleNext = () => {
    if (currentIndex < slides.length - 1) {
      setDirection(1);
      setCurrentIndex((prev) => prev + 1);
    } else {
      localStorage.setItem('hasSeenWelcome', 'true');
      navigate('/user/home');
    }
  };

  const handleSkip = () => {
    localStorage.setItem('hasSeenWelcome', 'true');
    navigate('/user/home');
  };

  const handleDragEnd = (event, info) => {
    const swipeThreshold = 50;
    if (info.offset.x < -swipeThreshold) {
      // Swiped left -> Next
      handleNext();
    } else if (info.offset.x > swipeThreshold) {
      // Swiped right -> Prev
      if (currentIndex > 0) {
        setDirection(-1);
        setCurrentIndex((prev) => prev - 1);
      }
    }
  };

  const slideVariants = {
    enter: (dir) => ({
      x: dir > 0 ? '100%' : '-100%',
      opacity: 0
    }),
    center: {
      x: 0,
      opacity: 1,
      transition: {
        x: { type: 'spring', stiffness: 300, damping: 30 },
        opacity: { duration: 0.2 }
      }
    },
    exit: (dir) => ({
      x: dir < 0 ? '100%' : '-100%',
      opacity: 0,
      transition: {
        x: { type: 'spring', stiffness: 300, damping: 30 },
        opacity: { duration: 0.2 }
      }
    })
  };

  const currentSlide = slides[currentIndex];

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800;900&display=swap');
        
        .onboarding-root {
          position: relative;
          width: 100%;
          height: 100dvh;
          min-height: 100dvh;
          overflow: hidden;
          font-family: 'Montserrat', sans-serif;
          display: flex;
          flex-direction: column;
          transition: background-color 0.5s ease;
          user-select: none;
        }

        .slide-container {
          flex: 1;
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          overflow: hidden;
          padding-top: 90px;
        }

        .slide-image {
          width: 100%;
          height: 100%;
          object-fit: contain;
          max-height: 60vh;
        }

        .skip-btn {
          position: absolute;
          top: 24px;
          right: 24px;
          background: transparent;
          border: none;
          font-size: 15px;
          font-weight: 500;
          cursor: pointer;
          z-index: 50;
          transition: opacity 0.2s;
        }

        .skip-btn:active {
          opacity: 0.6;
        }

        .bottom-card {
          background-color: ${isDark ? '#18181b' : '#FFFFFF'};
          border-top: ${isDark ? '1px solid #27272a' : 'none'};
          border-top-left-radius: 20px;
          border-top-right-radius: 20px;
          padding: 24px 20px 20px 20px;
          display: flex;
          flex-direction: column;
          gap: 14px;
          box-shadow: ${isDark ? '0 -4px 25px rgba(0, 0, 0, 0.4)' : '0 -4px 20px rgba(0, 0, 0, 0.05)'};
          z-index: 10;
          transition: background-color 0.3s ease, border-color 0.3s ease;
        }

        .bottom-card-title {
          color: ${isDark ? '#FFFFFF' : '#1C1C1E'};
          font-size: clamp(15px, 4.2vw, 18px);
          font-weight: 700;
          line-height: 1.3;
          margin: 0;
          white-space: nowrap;
          text-overflow: ellipsis;
          overflow: hidden;
          text-align: center;
        }

        .bottom-card-desc {
          color: ${isDark ? '#a1a1aa' : '#5A5D75'};
          font-size: 13px;
          font-weight: 400;
          line-height: 1.45;
          margin: 0;
          min-height: 48px;
          text-align: center;
        }

        .controls-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-top: 4px;
        }

        .pagination-dots {
          display: flex;
          align-items: center;
          gap: 4px;
        }

        .dot-wrapper {
          width: 16px;
          height: 16px;
          display: flex;
          align-items: center;
          justify-content: center;
          position: relative;
        }

        .dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background-color: ${isDark ? '#3f3f46' : 'rgba(0, 0, 0, 0.15)'};
          transition: all 0.3s ease;
        }

        .dot-active {
          background-color: #B33A35;
          width: 10px;
          height: 10px;
        }

        .dot-ring {
          position: absolute;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          border: 2px solid #B33A35;
          box-sizing: border-box;
        }

        .next-btn {
          width: 38px;
          height: 38px;
          border-radius: 50%;
          background-color: #B33A35;
          border: none;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          color: #FFFFFF;
          font-size: 14px;
          transition: transform 0.2s, background-color 0.2s;
          box-shadow: 0 3px 10px rgba(179, 58, 53, 0.3);
        }

        .next-btn:active {
          transform: scale(0.95);
          background-color: #9E2E2A;
        }

        @supports (padding-bottom: env(safe-area-inset-bottom)) {
          .bottom-card {
            padding-bottom: calc(40px + env(safe-area-inset-bottom));
          }
        }
      `}</style>

      <div className="onboarding-root" style={{ backgroundColor: isDark ? '#121215' : currentSlide.bgColor }}>
        {/* Skip button at top right */}
        <button 
          className="skip-btn" 
          onClick={handleSkip} 
          style={{ color: isDark ? '#f4f4f5' : currentSlide.textColor }}
        >
          Skip
        </button>

        {/* Swipeable images area */}
        <div className="slide-container">
          <AnimatePresence initial={false} custom={direction} mode="wait">
            <motion.div
              key={currentIndex}
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              drag="x"
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.4}
              onDragEnd={handleDragEnd}
              style={{
                width: '100%',
                height: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'absolute',
                cursor: 'grab'
              }}
              whileTap={{ cursor: 'grabbing' }}
            >
              <img
                src={currentSlide.image}
                alt={currentSlide.title}
                className="slide-image transition-all duration-300"
                draggable="false"
              />
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Bottom text & action area */}
        <div className="bottom-card">
          <motion.h2 
            key={`title-${currentIndex}`}
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="bottom-card-title"
          >
            {currentSlide.title}
          </motion.h2>

          <motion.p 
            key={`desc-${currentIndex}`}
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.1 }}
            className="bottom-card-desc"
          >
            {currentSlide.description}
          </motion.p>

          <div className="controls-row">
            {/* Pagination Indicators */}
            <div className="pagination-dots">
              {slides.map((slide, idx) => (
                <div key={slide.id} className="dot-wrapper">
                  {currentIndex === idx && (
                    <motion.div 
                      layoutId="activeRing" 
                      className="dot-ring"
                      transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                    />
                  )}
                  <div className={`dot ${currentIndex === idx ? 'dot-active' : ''}`} />
                </div>
              ))}
            </div>

            {/* Next Button */}
            <button className="next-btn" onClick={handleNext}>
              <svg 
                width="20" 
                height="20" 
                viewBox="0 0 24 24" 
                fill="none" 
                stroke="currentColor" 
                strokeWidth="2.5" 
                strokeLinecap="round" 
                strokeLinejoin="round"
              >
                <line x1="5" y1="12" x2="19" y2="12"></line>
                <polyline points="12 5 19 12 12 19"></polyline>
              </svg>
            </button>
          </div>
        </div>
      </div>
    </>
  );
};

export default Welcome;
