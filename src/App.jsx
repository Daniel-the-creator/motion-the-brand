import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import Layout from './components/layout/Layout';
import Home from './pages/Home';
import Shop from './pages/Shop';
import ProductDetails from './pages/ProductDetails';
import Collections from './pages/Collections';
import CollectionDetail from './pages/CollectionDetail';
import About from './pages/About';
import Contact from './pages/Contact';
import Shipping from './pages/Shipping';
import Policies from './pages/Policies';
import Checkout from './pages/Checkout';
import PaymentCallback from './pages/PaymentCallback';
import Receipt from './pages/Receipt';
import NotFound from './pages/NotFound';
import { Spinner } from './components/ui/States';

// Admin code is split out so customers never download it.
const Admin = lazy(() => import('./pages/Admin'));

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/shop" element={<Shop />} />
        <Route path="/product/:slug" element={<ProductDetails />} />
        <Route path="/collections" element={<Collections />} />
        <Route path="/collections/:slug" element={<CollectionDetail />} />
        <Route path="/about" element={<About />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/shipping" element={<Shipping />} />
        <Route path="/policies" element={<Policies />} />
        <Route path="/refund-policy" element={<Policies />} />
        <Route path="/returns" element={<Policies />} />
        <Route path="/checkout" element={<Checkout />} />
        <Route path="/payment/callback" element={<PaymentCallback />} />
        <Route path="/checkout/verify" element={<PaymentCallback />} />
        <Route path="/receipt" element={<Receipt />} />
        <Route path="/receipt/:orderNumber" element={<Receipt />} />
        <Route path="/admin" element={<Suspense fallback={<div className="pt-32"><Spinner /></div>}><Admin /></Suspense>} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

