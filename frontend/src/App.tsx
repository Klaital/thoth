import { Routes, Route, Navigate } from "react-router-dom";
import AuthCallbackPage from "./pages/AuthCallbackPage";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import CollectionsPage from "./pages/CollectionsPage";
import CollectionDetailPage from "./pages/CollectionDetailPage";
import NewCollectionPage from "./pages/NewCollectionPage";
import AddItemPage from "./pages/AddItemPage";
import DecksPage from "./pages/DecksPage";
import NewDeckPage from "./pages/NewDeckPage";
import DeckDetailPage from "./pages/DeckDetailPage";
import DeckCheckoutPage from "./pages/DeckCheckoutPage";
import DeckReturnPage from "./pages/DeckReturnPage";
import SetsPage from "./pages/SetsPage";
import SetChecklistPage from "./pages/SetChecklistPage";
import { useAuth } from "./context/AuthContext";

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { token } = useAuth();
  if (!token) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/auth/callback" element={<AuthCallbackPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route
        path="/collections"
        element={
          <RequireAuth>
            <CollectionsPage />
          </RequireAuth>
        }
      />
      <Route
        path="/collections/new"
        element={
          <RequireAuth>
            <NewCollectionPage />
          </RequireAuth>
        }
      />
      <Route
        path="/collections/:id"
        element={
          <RequireAuth>
            <CollectionDetailPage />
          </RequireAuth>
        }
      />
      <Route
        path="/collections/:id/add"
        element={
          <RequireAuth>
            <AddItemPage />
          </RequireAuth>
        }
      />
      <Route
        path="/sets"
        element={
          <RequireAuth>
            <SetsPage />
          </RequireAuth>
        }
      />
      <Route
        path="/sets/:code"
        element={
          <RequireAuth>
            <SetChecklistPage />
          </RequireAuth>
        }
      />
      <Route
        path="/decks"
        element={
          <RequireAuth>
            <DecksPage />
          </RequireAuth>
        }
      />
      <Route
        path="/decks/new"
        element={
          <RequireAuth>
            <NewDeckPage />
          </RequireAuth>
        }
      />
      <Route
        path="/decks/:id"
        element={
          <RequireAuth>
            <DeckDetailPage />
          </RequireAuth>
        }
      />
      <Route
        path="/decks/:id/checkout"
        element={
          <RequireAuth>
            <DeckCheckoutPage />
          </RequireAuth>
        }
      />
      <Route
        path="/decks/:id/return"
        element={
          <RequireAuth>
            <DeckReturnPage />
          </RequireAuth>
        }
      />
      <Route path="/" element={<Navigate to="/collections" replace />} />
    </Routes>
  );
}
