import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

export default function AgentReferralDashboard() {
  const navigate = useNavigate();
  const API_BASE = (
    import.meta.env.VITE_API_URL ||
    import.meta.env.VITE_API_BASE ||
    "http://localhost:5002"
  ).replace(/\/$/, "");

  const [agent] = useState(() => {
    try {
      const stored = sessionStorage.getItem("agentUser");
      return stored ? JSON.parse(stored) : null;
    } catch (error) {
      console.error("Invalid stored agent session:", error);
      return null;
    }
  });
  const [referralData, setReferralData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [fullName, setFullName] = useState("");
  const [upiOrMobile, setUpiOrMobile] = useState("");
  const [formError, setFormError] = useState("");

  const fetchReferralData = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const token = localStorage.getItem("agentToken");
      if (!token) {
        localStorage.removeItem("dwellagent_user");
        sessionStorage.removeItem("agentUser");
        navigate("/agent-login", { replace: true });
        return;
      }

      const response = await fetch(`${API_BASE}/api/referrals`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });

      if (response.status === 401) {
        localStorage.removeItem("agentToken");
        localStorage.removeItem("dwellagent_user");
        sessionStorage.removeItem("agentUser");
        navigate("/agent-login", { replace: true });
        return;
      }

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to load referral information.");
      }

      setReferralData(data);
    } catch (requestError) {
      console.error("Referral dashboard error:", requestError);
      setError(requestError.message || "Failed to load referral information.");
    } finally {
      setLoading(false);
    }
  }, [API_BASE, navigate]);

  useEffect(() => {
    if (!agent?.agentId) {
      sessionStorage.removeItem("agentUser");
      navigate("/agent-login", { replace: true });
      return;
    }

    Promise.resolve().then(fetchReferralData);
  }, [agent, fetchReferralData, navigate]);

  const handleWithdrawSubmit = (event) => {
    event.preventDefault();

    const amount = Number(withdrawAmount);
    const commission = Number(referralData?.totalCommission || 0);

    if (!fullName.trim()) {
      setFormError("Please enter your full name.");
      return;
    }

    if (!upiOrMobile.trim()) {
      setFormError("Please enter your UPI ID or mobile number.");
      return;
    }

    if (!Number.isFinite(amount) || amount < 1) {
      setFormError("Minimum ₹1 is required to withdraw.");
      return;
    }

    if (amount > commission) {
      setFormError("Withdrawal amount cannot exceed your referral commission.");
      return;
    }

    setFormError("");
    setShowWithdraw(false);
    setShowSuccess(true);
  };

  if (!agent) return null;

  const referredMembers = referralData?.referredMembers || [];
  const referralId = agent.loginId || agent.agentId;
  const totalCommission = Number(referralData?.totalCommission || 0);

  return (
    <div
      className="min-h-screen"
      style={{
        background:
          "linear-gradient(135deg, #fff7f3 0%, #ffe8dc 50%, #fff7f3 100%)",
      }}
    >
      <nav
        className="flex items-center justify-between px-8 py-4 shadow-sm"
        style={{
          background: "rgba(255,255,255,0.8)",
          borderBottom: "1px solid #fdd9c8",
        }}
      >
        <div
          className="text-xl font-extrabold tracking-wide cursor-pointer"
          style={{ color: "#c2511f" }}
          onClick={() => navigate("/agent-dashboard")}
        >
          DWELLAGENT
        </div>

        <button
          onClick={() => navigate("/agent-dashboard")}
          className="px-4 py-2 rounded-full text-sm font-bold"
          style={{
            border: "1px solid #fdd9c8",
            color: "#c2511f",
            background: "#fff",
          }}
        >
          Back to Properties
        </button>
      </nav>

      <main className="max-w-5xl mx-auto px-4 py-10">
        <div className="mb-7">
          <h1 className="text-3xl font-extrabold" style={{ color: "#7c2d12" }}>
            My Referral Dashboard
          </h1>
          <p className="mt-2 text-sm" style={{ color: "#a8674a" }}>
            Track your referred agents and referral earnings.
          </p>
        </div>

        <div
          className="rounded-2xl p-6 shadow-md mb-6"
          style={{ background: "#fff", border: "1px solid #fdd9c8" }}
        >
          <p className="text-sm font-semibold mb-2" style={{ color: "#a8674a" }}>
            My Referral ID
          </p>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-2xl font-extrabold" style={{ color: "#c2511f" }}>
              {referralId}
            </h2>
            <button
              onClick={() => navigator.clipboard.writeText(referralId)}
              className="px-4 py-2 rounded-lg text-sm font-bold"
              style={{
                background: "#fff1e9",
                color: "#c2511f",
                border: "1px solid #fdd9c8",
              }}
            >
              Copy Referral ID
            </button>
          </div>
          <p className="text-xs mt-2" style={{ color: "#a8674a" }}>
            Share this ID with people who want to register as agents.
          </p>
        </div>

        <div className="mb-7">
          <div
            className="rounded-2xl p-6 shadow-md"
            style={{ background: "#fff", border: "1px solid #fdd9c8" }}
          >
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div>
                <p className="text-sm" style={{ color: "#a8674a" }}>
                  Total Referral Commission
                </p>
                <h2 className="text-2xl font-extrabold mt-2" style={{ color: "#16a34a" }}>
                  ₹{totalCommission.toLocaleString("en-IN")}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFormError("");
                  setShowWithdraw(true);
                }}
                className="px-5 py-3 rounded-lg text-sm font-bold text-white"
                style={{ background: "#c2511f" }}
              >
                Withdraw/Redeam
              </button>
            </div>
          </div>
        </div>

        <div
          className="rounded-2xl p-6 shadow-md mb-7"
          style={{ background: "#fff", border: "1px solid #fdd9c8" }}
        >
          <div className="flex items-center justify-between flex-wrap gap-2 mb-5">
            <h2 className="text-xl font-extrabold" style={{ color: "#7c2d12" }}>
              Referred Accepted Members
            </h2>
            <span
              className="text-sm font-bold px-3 py-1 rounded-full"
              style={{ background: "#fff1e9", color: "#c2511f" }}
            >
              {referredMembers.length} Members
            </span>
          </div>

          {loading ? (
            <p style={{ color: "#a8674a" }}>Loading referral details...</p>
          ) : error ? (
            <p className="text-sm text-red-600">{error}</p>
          ) : referredMembers.length === 0 ? (
            <div className="text-center py-8">
              <p className="font-bold" style={{ color: "#7c2d12" }}>
                No referred members yet
              </p>
              <p className="text-sm mt-1" style={{ color: "#a8674a" }}>
                Share your referral ID to invite new agents.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr style={{ color: "#a8674a", borderBottom: "1px solid #fdd9c8" }}>
                    <th className="py-3 pr-3">Agent Name</th>
                    <th className="py-3 pr-3">Agent ID</th>
                    <th className="py-3 pr-3">Payment</th>
                    <th className="py-3 pr-3">Commission</th>
                  </tr>
                </thead>
                <tbody>
                  {referredMembers.map((member) => (
                    <tr
                      key={member.agentId}
                      style={{ borderBottom: "1px solid #fff0e8", color: "#7c2d12" }}
                    >
                      <td className="py-3 pr-3 font-semibold">{member.name}</td>
                      <td className="py-3 pr-3">{member.agentId}</td>
                      <td className="py-3 pr-3">
                        ₹{Number(member.paymentAmount || 0).toLocaleString("en-IN")}
                      </td>
                      <td className="py-3 pr-3 font-bold" style={{ color: "#16a34a" }}>
                        ₹{Number(member.commissionAmount || 0).toLocaleString("en-IN")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>

      {showWithdraw && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center px-4"
          style={{ background: "rgba(124,45,18,0.35)" }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShowWithdraw(false);
          }}
        >
          <form
            onSubmit={handleWithdrawSubmit}
            className="rounded-2xl p-6 w-full max-w-md shadow-xl"
            style={{ background: "#fff", border: "1px solid #fdd9c8" }}
          >
            <h2 className="text-xl font-extrabold" style={{ color: "#7c2d12" }}>
              Withdraw Commission
            </h2>
            <p className="text-sm mt-2 mb-5" style={{ color: "#a8674a" }}>
              Minimum ₹1 to withdraw
            </p>

            <label className="block text-sm font-semibold mb-2" style={{ color: "#7c2d12" }}>
              Enter the amount
            </label>
            <input
              type="number"
              min="1"
              max={totalCommission}
              step="0.01"
              value={withdrawAmount}
              onChange={(event) => setWithdrawAmount(event.target.value)}
              className="w-full border rounded-lg px-3 py-2 mb-4"
              style={{ borderColor: "#fdd9c8", color: "#7c2d12" }}
              required
            />

            <label className="block text-sm font-semibold mb-2" style={{ color: "#7c2d12" }}>
              Your full name
            </label>
            <input
              type="text"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              className="w-full border rounded-lg px-3 py-2 mb-4"
              style={{ borderColor: "#fdd9c8", color: "#7c2d12" }}
              required
            />

            <label className="block text-sm font-semibold mb-2" style={{ color: "#7c2d12" }}>
              UPI ID / Mobile number
            </label>
            <input
              type="text"
              value={upiOrMobile}
              onChange={(event) => setUpiOrMobile(event.target.value)}
              className="w-full border rounded-lg px-3 py-2"
              style={{ borderColor: "#fdd9c8", color: "#7c2d12" }}
              required
            />

            {formError && (
              <p className="text-sm mt-3 text-red-600" role="alert">
                {formError}
              </p>
            )}

            <div className="flex gap-3 mt-5">
              <button
                type="button"
                onClick={() => setShowWithdraw(false)}
                className="flex-1 py-3 rounded-xl font-bold"
                style={{ color: "#c2511f", border: "1px solid #fdd9c8" }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 py-3 rounded-xl text-white font-bold"
                style={{ background: "#c2511f" }}
              >
                Submit
              </button>
            </div>
          </form>
        </div>
      )}

      {showSuccess && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center px-4"
          style={{ background: "rgba(124,45,18,0.35)" }}
        >
          <div
            className="rounded-2xl p-8 w-full max-w-sm shadow-xl text-center"
            style={{ background: "#fff", border: "1px solid #fdd9c8" }}
            role="dialog"
            aria-modal="true"
          >
            <div className="text-5xl mb-3" aria-hidden="true">
              🌸🌼🌸
            </div>
            <h2 className="text-xl font-extrabold" style={{ color: "#166534" }}>
              Money credited to your account successfully
            </h2>
            <button
              type="button"
              onClick={() => {
                setShowSuccess(false);
                setWithdrawAmount("");
                setFullName("");
                setUpiOrMobile("");
              }}
              className="mt-6 w-full py-3 rounded-xl text-white font-bold"
              style={{ background: "#c2511f" }}
            >
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
