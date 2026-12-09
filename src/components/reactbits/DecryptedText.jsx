import { useEffect, useState, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';

const CHARACTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*()_+~|}{[]:;?><,./-=';

export default function DecryptedText({
  text = '',
  speed = 40,
  maxIterations = 12,
  characters = CHARACTERS,
  className = '',
  parentClassName = '',
  revealDirection = 'start',
  animateOn = 'view'
}) {
  const prefersReducedMotion = useReducedMotion();
  const [displayText, setDisplayText] = useState(text);
  const [isHovering, setIsHovering] = useState(false);
  const [isDecrypted, setIsDecrypted] = useState(false);
  const containerRef = useRef(null);

  // Sync display text whenever `text` prop changes (e.g., language toggle)
  useEffect(() => {
    setDisplayText(text);
    setIsDecrypted(false);
  }, [text]);

  useEffect(() => {
    if (prefersReducedMotion || !text) {
      setDisplayText(text);
      return undefined;
    }

    let interval;
    let currentIteration = 0;

    const startDecryption = () => {
      const targetText = text;
      const textLength = targetText.length;
      clearInterval(interval);
      currentIteration = 0;

      interval = setInterval(() => {
        setDisplayText(() => {
          return targetText
            .split('')
            .map((char, index) => {
              if (char === ' ') return ' ';
              if (char === '.' || char === ',' || char === '-') return char;

              let isRevealed = false;
              if (revealDirection === 'start') {
                isRevealed = index < (currentIteration / maxIterations) * textLength;
              } else if (revealDirection === 'end') {
                isRevealed = index > textLength - (currentIteration / maxIterations) * textLength;
              } else {
                isRevealed = Math.random() < currentIteration / maxIterations;
              }

              if (isRevealed) {
                return char;
              }
              return characters[Math.floor(Math.random() * characters.length)];
            })
            .join('');
        });

        currentIteration++;
        if (currentIteration > maxIterations) {
          clearInterval(interval);
          setDisplayText(text);
          setIsDecrypted(true);
        }
      }, speed);
    };

    if (animateOn === 'view') {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting && !isDecrypted) {
              startDecryption();
            }
          });
        },
        { threshold: 0.1 }
      );

      if (containerRef.current) {
        observer.observe(containerRef.current);
      }

      return () => {
        clearInterval(interval);
        observer.disconnect();
      };
    } else if (animateOn === 'hover' && isHovering) {
      startDecryption();
      return () => clearInterval(interval);
    }

    return undefined;
  }, [text, speed, maxIterations, characters, revealDirection, animateOn, isHovering, isDecrypted, prefersReducedMotion]);

  return (
    <span
      ref={containerRef}
      className={`inline-block ${parentClassName}`}
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
    >
      <span className={className}>{prefersReducedMotion ? text : displayText}</span>
    </span>
  );
}
