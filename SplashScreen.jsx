import { useEffect } from "react";
import gymLogo from "./gymlogo.svg";

export default function SplashScreen({ onFinish }) {
  useEffect(() => {
    const timer = window.setTimeout(onFinish, 1600);
    return () => window.clearTimeout(timer);
  }, [onFinish]);

  return (
    <div className="min-h-dvh flex items-center justify-center bg-black">
      <div className="text-center">
        <img
          src={gymLogo}
          alt="The Lucky's Gymnasium"
          className="w-48 h-48 object-contain mx-auto"
        />
        <p className="mt-4 text-lime-400 font-bold text-xl">
          The Lucky's Gymnasium
        </p>
      </div>
    </div>
  );
}
