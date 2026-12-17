import React, { useEffect, useState, useRef, useMemo } from "react";
import { Plus, Search, Edit, Trash2, Package, PackagePlus, Eye, ChevronDown, ChevronUp, Loader2, ImagePlus, X, Box, Copy, Images, Camera, Sparkles, Check, LayoutGrid, List, AlertTriangle, TrendingUp, Coins, Store, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Popover, PopoverContent, PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from "@/components/ui/command";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { motion, AnimatePresence } from "framer-motion";
import { PageLoader, Loader } from "@/components/common/Loader";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useQueryClient } from "@tanstack/react-query";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { productsKeys, usePaginatedProducts, useCreateProduct, useEditProduct, useDeleteProduct } from "@/hooks/useProducts";
import { useSuppliers } from "@/hooks/useSuppliers";
import { fetchInventory, adjustStock, clearError as clearInventoryError } from "@/store/inventorySlice";
import { fetchShops } from "@/store/shopsSlice";
import { ErrorAlert } from "@/components/ErrorAlert";
import { formatTZS } from "@/data/mockData";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import type { Product } from "@/types";
import type { ProductDetails } from "@/lib/api/domains/ai";
import PageHeader from "@/components/common/PageHeader";
import { useUserRole } from "@/hooks/useUserRole";
import { useActivityLogger } from "@/hooks/useActivityLogger";
import { useI18n } from "@/lib/i18n";
import { useSubscription } from "@/hooks/useSubscription";
import { compressImage, compressImages } from "@/lib/imageUtils";
import { uploadImageOnApi } from "@/lib/api/domains/uploads";
import { logErrorEvent } from "@/lib/errorLogger";
import { ProfessionalImage } from "@/components/common/ProfessionalImage";
import { CameraCapture } from "@/components/common/CameraCapture";
import { Facebook, Share2 } from "lucide-react";
import { fetchFacebookConnection, postProductToFacebook } from "@/lib/api/domains/social";
import { fetchTikTokConnection } from "@/lib/api/domains/tiktok";
import { TikTokIcon } from "@/components/shops/TikTokConnect";
import TikTokPublishDialog from "@/components/shops/TikTokPublishDialog";
import AIAdGeneratorDialog from "@/components/shops/AIAdGeneratorDialog";
import TapToAddCatalogDialog from "@/components/catalog/TapToAddCatalogDialog";
import { Field, FieldGrid, FormSection, fieldA11y } from "@/components/forms/Field";
import { MoneyField, NumberField, amountValue } from "@/components/forms/MoneyField";
import { BarcodeField } from "@/components/forms/BarcodeField";
import { fieldErrorsOf, generalErrorOf } from "@/lib/api/fieldErrors";
import SerialsManagerDialog from "@/components/catalog/SerialsManagerDialog";
import { BarcodeScanner } from "@/components/common/BarcodeScanner";
import { ScanToIntakeDialog, type PhotoSubmitResult, type PhotoSubmitRow } from "@/components/products/ScanToIntakeDialog";
import Fuse from "fuse.js";

import { categoryTree, getCategoryName, normalizeCategories, mapBusinessToProductCategories, matchCategoryByName } from "@/lib/categories";
import { UNITS, matchUnitByName, unitLabel } from "@/lib/units";

const defaultForm = {
  name: "", categories: [] as string[], buyingPrice: 0 as number | string, sellingPrice: 0 as number | string,
  moq: 1 as number | string,
  prices: [] as { type: string; price: number | string }[],
  supplier: "", sku: "", barcode: "", brand: "", description: "", unit: "pcs",
  weight: "", size: "", color: "", expiryDate: "", status: "active" as "active" | "inactive" | "discontinued",
  tags: "", warranty: "", taxRate: 0 as number | string, imageUrls: [] as string[],
  storeLocation: "",
  publishToFacebook: false,
  publishToDirectory: false,
  publishToDeliveryApp: false,
  initialStock: 0 as number | string,
};

/**
 * What the form refuses to send, said in the rep's own language next to the box it belongs to.
 *
 * This used to be one disabled submit button and a browser bubble: a rep who left the price out got
 * no reason, and "Hifadhi & Ongeza Nyingine" simply would not answer.
 */
function productFormProblems(
  form: typeof defaultForm,
  messages: { name: string; category: string; buying: string; selling: string },
): Record<string, string> {
  const problems: Record<string, string> = {};
  if (!String(form.name).trim()) problems.name = messages.name;
  if (form.categories.length === 0) problems.categories = messages.category;
  if (amountValue(String(form.buyingPrice)) <= 0) problems.buyingPrice = messages.buying;
  if (amountValue(String(form.sellingPrice)) <= 0) problems.sellingPrice = messages.selling;
  return problems;
}

/** DRF names its columns in snake_case; the form's fields are the ones the rep can see. */
const SERVER_FIELD_OF_COLUMN: Record<string, string> = {
  buying_price: "buyingPrice",
  selling_price: "sellingPrice",
  store_location: "storeLocation",
  tax_rate: "taxRate",
  image_urls: "imageUrls",
  initial_stock: "initialStock",
};

/** A price nobody has typed yet is an empty box, not a box that says 0. */
function priceText(value: number | string): string {
  return value === 0 || value === "0" ? "" : String(value);
}

const units = UNITS;

export default function Products() {
  const dispatch = useAppDispatch();
  const queryClient = useQueryClient();
  const currentShopId = useAppSelector((s) => s.shops.currentShopId);
  const { permissions } = useUserRole();
  const { log: logActivity } = useActivityLogger();
  const { data: paginatedData, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading: productsLoading, error: rqError } = usePaginatedProducts(currentShopId);
  const { data: suppliers = [] } = useSuppliers(currentShopId);
  const products = React.useMemo(() => paginatedData ? paginatedData.pages.flatMap(p => p.products) : [], [paginatedData]);
  const productsError = rqError ? rqError.message : null;
  const hasMore = hasNextPage;

  const createProductMutation = useCreateProduct(currentShopId);
  const editProductMutation = useEditProduct(currentShopId);
  const deleteProductMutation = useDeleteProduct(currentShopId);
  const { inventory, loading: inventoryLoading, error: inventoryError } = useAppSelector((s) => s.inventory);
  const shops = useAppSelector((s) => s.shops.shops);
  const currentShop = shops.find(s => s.id === currentShopId);
  const user = useAppSelector((s) => s.auth.user);
  const { t } = useI18n();
  const { canAddProduct } = useSubscription();
  const [search, setSearch] = useState("");
  const [selectedFilters, setSelectedFilters] = useState<string[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [serialsProduct, setSerialsProduct] = useState<Product | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [form, setForm] = useState(defaultForm);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);
  const [productToShare, setProductToShare] = useState<Product | null>(null);
  const [productToShareTikTok, setProductToShareTikTok] = useState<Product | null>(null);
  const [sharing, setSharing] = useState(false);
  const [fbConnected, setFbConnected] = useState<boolean | null>(null);
  const [ttConnected, setTtConnected] = useState<boolean | null>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const [barcodeScanOpen, setBarcodeScanOpen] = useState(false);
  const [barcodeScanNonce, setBarcodeScanNonce] = useState(0);
  const [detailsQueue, setDetailsQueue] = useState<ProductDetails[]>([]);
  const [scanFilled, setScanFilled] = useState(false);

  useEffect(() => {
    if (user?.id && shops.length === 0) {
      dispatch(fetchShops(user.id));
    }
  }, [user?.id, shops.length, dispatch]);

  useEffect(() => {
    async function checkSocial() {
      if (!currentShopId) return;
      try {
        const connection = await fetchFacebookConnection(currentShopId);
        setFbConnected(connection !== null);
      } catch (err) {
        console.error("Facebook connection check failed:", err);
        setFbConnected(false);
      }
      try {
        const connection = await fetchTikTokConnection(currentShopId);
        setTtConnected(connection !== null);
      } catch (err) {
        console.error("TikTok connection check failed:", err);
        setTtConnected(false);
      }
    }
    checkSocial();
  }, [currentShopId]);

  useEffect(() => {
    if (currentShopId) {
      dispatch(fetchInventory(currentShopId));
    }
  }, [currentShopId, dispatch]);

  const handleLoadMore = () => {
    if (currentShopId && hasMore && !productsLoading && !isFetchingNextPage) {
      fetchNextPage();
    }
  };

  const loading = productsLoading || inventoryLoading;

  // Only show full-page loader on INITIAL load or shop change.
  // Subsequent updates shouldn't blank out the UI.
  const isInitialLoad = (productsLoading || inventoryLoading) && products.length === 0;

  const filtered = useMemo(() => {
    let result = products;
    
    if (selectedFilters.length > 0) {
      result = result.filter(p => {
        const pCats = normalizeCategories(p);
        return selectedFilters.every(f => pCats.includes(f));
      });
    }

    if (search.trim()) {
      const fuse = new Fuse(result, {
        keys: [
          { name: 'name', weight: 2.0 },
          { name: 'brand', weight: 1.0 },
          { name: 'sku', weight: 0.5 },
          { name: 'barcode', weight: 0.5 }
        ],
        threshold: 0.3,
        ignoreLocation: true,
        useExtendedSearch: true,
      });
      result = fuse.search(search).map(r => r.item);
    }
    return result;
  }, [products, search, selectedFilters]);

  const getProductStock = (productId: string) => inventory.find(i => i.productId === productId);

  const [viewMode, setViewMode] = useState<"grid" | "table">("grid");

  // Stats calculations
  const totalProductsCount = products.length;
  
  const totalStockCount = useMemo(() => {
    return products.reduce((sum, p) => {
      const stock = inventory.find(i => i.productId === p.id);
      return sum + (stock?.quantity || 0);
    }, 0);
  }, [products, inventory]);

  const lowStockCount = useMemo(() => {
    return products.filter(p => {
      const stock = inventory.find(i => i.productId === p.id);
      const qty = stock?.quantity || 0;
      const min = stock?.minStock || 5;
      return qty <= min && qty > 0;
    }).length;
  }, [products, inventory]);

  const outOfStockCount = useMemo(() => {
    return products.filter(p => {
      const stock = inventory.find(i => i.productId === p.id);
      return (stock?.quantity || 0) === 0;
    }).length;
  }, [products, inventory]);

  const totalInventoryValue = useMemo(() => {
    return products.reduce((sum, p) => {
      const stock = inventory.find(i => i.productId === p.id);
      return sum + ((stock?.quantity || 0) * p.sellingPrice);
    }, 0);
  }, [products, inventory]);

  // Filter category tree based on shop's configured categories
  const shopCategoryTree = useMemo(() => {
    let effectiveCats = currentShop?.productCategories;
    
    // Fallback migration logic for legacy shops
    if (!effectiveCats || effectiveCats.length === 0) {
      if (currentShop?.categories && currentShop.categories.length > 0) {
        effectiveCats = mapBusinessToProductCategories(currentShop.categories);
      }
    }

    if (!effectiveCats || effectiveCats.length === 0) {
      return categoryTree;
    }
    
    const shopCatIds = new Set(effectiveCats);
    return categoryTree
      .map(group => {
        // If the shop selected the entire parent group, include it with all its children
        if (shopCatIds.has(group.id)) {
          return { ...group };
        }
        
        // Otherwise, filter children to only the ones the shop specifically selected
        const children = group.children?.filter(cat => shopCatIds.has(cat.id)) || [];
        return { ...group, children };
      })
      .filter(group => group.children && group.children.length > 0);
  }, [currentShop]);

  // Filter category tree to ONLY show active categories (ones with products)
  const activeCategoryTree = useMemo(() => {
    const productCatIds = new Set(products.flatMap(p => p.categories || []).filter(Boolean));
    
    return categoryTree
      .map(group => {
        const children = group.children?.filter(cat => productCatIds.has(cat.id)) || [];
        return { ...group, children };
      })
      .filter(group => group.children.length > 0);
  }, [products]);

  // Quick categories slider
  const quickCategories = useMemo(() => {
    return activeCategoryTree.flatMap(group => group.children || []);
  }, [activeCategoryTree]);

  const toggleQuickCategory = (catId: string) => {
    setSelectedFilters(prev => prev.includes(catId) ? [] : [catId]);
  };

  const resetForm = () => {
    setForm(defaultForm);
    setFieldErrors({});
    setScanFilled(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const applyDetailsToForm = (details: ProductDetails, image?: string) => {
    setEditingProduct(null);
    setForm((f) => {
      const extraText = Object.entries(details.extra ?? {})
        .map(([key, value]) => `${key}: ${value}`)
        .join("; ");
      const description = [details.description, extraText].filter(Boolean).join("\n");
      const treeMatches = shopCategoryTree.flatMap((g) => g.children || []);
      const matchedId = matchCategoryByName(details.category, treeMatches);
      const unitValue = matchUnitByName(details.unit);
      return {
        ...f,
        name: details.name || f.name,
        brand: details.brand || f.brand,
        description: description || f.description,
        barcode: details.barcode || f.barcode,
        categories: matchedId ? [matchedId] : f.categories,
        buyingPrice: details.buyingPrice !== undefined ? String(details.buyingPrice) : f.buyingPrice,
        sellingPrice: details.sellingPrice !== undefined ? String(details.sellingPrice) : f.sellingPrice,
        initialStock: details.quantity !== undefined ? String(details.quantity) : f.initialStock,
        unit: unitValue || f.unit,
        size: details.size || f.size,
        weight: details.weight || f.weight,
        color: details.color || f.color,
        expiryDate: details.expiryDate || f.expiryDate,
        imageUrls: image ? [...f.imageUrls, image] : f.imageUrls,
      };
    });
    setScanFilled(true);
  };

  /**
   * Photo-scan review table: create each row as a real product right away
   * (same pipeline as the Add Product form) instead of handing off to the
   * form. Rows that fail stay in the table for a retry.
   */
  const handleSubmitPhotoRows = async (rows: PhotoSubmitRow[], image: string): Promise<PhotoSubmitResult> => {
    if (!currentShopId) {
      toast.error(t("products.selectShop"));
      return { created: 0, failed: rows };
    }
    let imageUrl = "";
    if (image.startsWith("data:")) {
      try {
        imageUrl = await uploadImageOnApi(image, {
          folder: "products",
          filename: `photoscan_${Date.now()}.jpg`,
        });
      } catch (err) {
        console.warn("Photo-scan image upload failed, continuing without image:", err);
      }
    }
    const treeMatches = shopCategoryTree.flatMap((g) => g.children || []);
    let created = 0;
    const failed: PhotoSubmitRow[] = [];
    for (const row of rows) {
      try {
        const matchedId = matchCategoryByName(row.category, treeMatches);
        const productData = {
          name: row.name,
          categories: matchedId ? [matchedId] : [],
          buyingPrice: row.buyingPrice ?? 0,
          sellingPrice: row.sellingPrice ?? 0,
          moq: 1,
          prices: row.prices ?? [],
          supplier: "",
          sku: row.sku || "",
          barcode: row.barcode || "",
          brand: row.brand || "",
          description: row.description || "",
          unit: row.unit || "pcs",
          weight: row.weight || "",
          size: row.size || "",
          color: row.color || "",
          expiryDate: row.expiryDate || "",
          status: "active" as const,
          tags: [] as string[],
          warranty: "",
          taxRate: 0,
          imageUrls: imageUrl ? [imageUrl] : [],
          imageUrl,
          storeLocation: row.storeLocation || "",
          publishToFacebook: row.publishToFacebook ?? false,
          publishToDirectory: row.publishToDirectory ?? false,
          publishToDeliveryApp: row.publishToDeliveryApp ?? false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        const id = await createProductMutation.mutateAsync({ ...productData, shopId: currentShopId } as unknown as Omit<Product, "id">);

        if (row.quantity && row.quantity > 0) {
          dispatch(adjustStock({
            productId: id,
            productName: row.name,
            shopId: currentShopId,
            type: "adjustment",
            quantity: row.quantity,
            reason: "Product Initialization",
            userId: user?.id || "unknown",
            userName: user?.displayName || "System",
          }));
        }

        logActivity({ action: "product_created", category: "product", details: `${row.name}`, metadata: { name: row.name, source: "photo_scan" } });
        created += 1;
      } catch (err) {
        console.error("Photo-scan product create failed:", err);
        toast.error(`${row.name}: ${err instanceof Error ? err.message : t("products.failed")}`);
        failed.push(row);
      }
    }
    if (created > 0) {
      toast.success(t("products.photoAddedMany").replace("{n}", String(created)));
    }
    return { created, failed };
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    
    setCompressing(true);
    try {
      const compressed = await compressImages(files, { quality: 0.6, maxWidth: 1000 });
      setForm(f => ({ ...f, imageUrls: [...f.imageUrls, ...compressed] }));
      toast.success(t("products.added"));
    } catch (err) {
      toast.error(t("common.error"));
    }
    setCompressing(false);
  };

  const removeImage = (index: number) => {
    setForm(f => ({ ...f, imageUrls: f.imageUrls.filter((_, i) => i !== index) }));
  };

  const sayProblem = (field: string, message?: string) =>
    setFieldErrors((prev) => {
      if (!message) return prev[field] ? Object.fromEntries(Object.entries(prev).filter(([k]) => k !== field)) : prev;
      return prev[field] === message ? prev : { ...prev, [field]: message };
    });

  /** A rep who is told "the name is missing" halfway down the form still has to find the box. */
  const focusProblem = (field: string) => {
    const el = document.getElementById(`product-${field}`);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.focus();
    else el.focus();
  };

  const currentProblems = () => productFormProblems(form, {
    name: t("products.errName"),
    category: t("products.errCategory"),
    buying: t("products.errBuyingPrice"),
    selling: t("products.errSellingPrice"),
  });

  const handleSubmit = async (e: React.FormEvent, keepOpen = false) => {
    e.preventDefault();
    if (!currentShopId) { toast.error(t("products.selectShop")); return; }
    const problems = currentProblems();
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) { focusProblem(Object.keys(problems)[0]); return; }
    setSubmitting(true);
    setProgress(20);
    try {
      const raw = { ...form };
      const cleaned = Object.fromEntries(
        Object.entries(raw).filter(([_, v]) => v !== undefined)
      ) as Partial<Product>;

      // ── Upload new images to the Django media endpoint in parallel ─────
      setProgress(35);
      const productTimestamp = Date.now();

      const uploadPromises = form.imageUrls.map(async (img, i) => {
        if (img.startsWith("data:")) {
          try {
            return await uploadImageOnApi(img, {
              folder: "products",
              filename: `${productTimestamp}_${i}.jpg`,
            });
          } catch (uploadErr) {
            console.warn(`Image ${i} upload failed, skipping:`, uploadErr);
            logErrorEvent({
              action: "product_image_upload_failed",
              category: "network",
              errorMessage: `Upload failed: ${uploadErr instanceof Error ? uploadErr.message : String(uploadErr)}`,
              shopId: currentShopId || "",
            });
            return null;
          }
        }
        return img;
      });

      const uploadResults = await Promise.all(uploadPromises);
      const uploadedUrls = uploadResults.filter((url): url is string => url !== null);
      // ───────────────────────────────────────────────────────────────────

      const productData = {
        name: form.name, categories: form.categories, buyingPrice: Number(form.buyingPrice), sellingPrice: Number(form.sellingPrice),
        moq: Number(form.moq),
        prices: (form.prices || []).map(p => ({ type: p.type, price: Number(p.price) })),
        supplier: form.supplier, sku: form.sku, barcode: form.barcode, brand: form.brand,
        description: form.description, unit: form.unit, weight: form.weight, size: form.size, color: form.color,
        expiryDate: form.expiryDate, status: form.status, tags: typeof form.tags === 'string' ? form.tags.split(",").map(t => t.trim()).filter(Boolean) : form.tags,
        warranty: form.warranty, taxRate: Number(form.taxRate), imageUrls: uploadedUrls,
        imageUrl: uploadedUrls[0] || "",
        storeLocation: form.storeLocation,
        publishToFacebook: form.publishToFacebook,
        publishToDirectory: form.publishToDirectory,
        publishToDeliveryApp: form.publishToDeliveryApp,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
      };

      setProgress(70);
      if (editingProduct) {
        await editProductMutation.mutateAsync({ id: editingProduct.id, data: productData as Partial<Product> });
        logActivity({ action: "product_updated", category: "product", details: `${productData.name}`, metadata: { productId: editingProduct.id } });
        toast.success(t("products.updated"));
      } else {
        setProgress(85);
        const id = await createProductMutation.mutateAsync({ ...productData, shopId: currentShopId } as unknown as Omit<Product, "id">);
        const productResult = { ...productData, id } as unknown as Product;

        // Run stock adjustment in the background without blocking the UI
        if (Number(form.initialStock) > 0) {
          dispatch(adjustStock({
            productId: productResult.id,
            productName: productResult.name,
            shopId: currentShopId,
            type: "adjustment",
            quantity: Number(form.initialStock) || 0,
            reason: "Product Initialization",
            userId: user?.id || "unknown",
            userName: user?.displayName || "System"
          }));
        }

        logActivity({ action: "product_created", category: "product", details: `${productData.name}`, metadata: { name: productData.name } });
        toast.success(t("products.added"));
      }
      if (!editingProduct && detailsQueue.length > 0) {
        const [head, ...rest] = detailsQueue;
        resetForm();
        setDetailsQueue(rest);
        applyDetailsToForm(head);
        setProgress(0);
        return;
      }
      setProgress(100);
      if (keepOpen) {
        const prevCategories = form.categories;
        const prevUnit = form.unit;
        resetForm();
        setForm(f => ({ ...f, categories: prevCategories, unit: prevUnit }));
        setProgress(0);
      } else {
        setDialogOpen(false);
        setEditingProduct(null);
        resetForm();
        setProgress(0);
      }
    } catch (err: unknown) {
      const error = err as Error;
      const fromServer = Object.fromEntries(
        Object.entries(fieldErrorsOf(err)).map(([column, message]) => [SERVER_FIELD_OF_COLUMN[column] ?? column, message]),
      );
      if (Object.keys(fromServer).length > 0) {
        setFieldErrors(fromServer);
        focusProblem(Object.keys(fromServer)[0]);
      }
      toast.error(generalErrorOf(err) || error.message || t("products.failed"));
    } finally {
      setSubmitting(false);
      setProgress(0);
    }
  };

  const handleDelete = async () => {
    if (!productToDelete) return;
    try {
      await deleteProductMutation.mutateAsync(productToDelete.id);
      logActivity({ action: "product_deleted", category: "product", details: `${productToDelete.name}`, metadata: { productId: productToDelete.id } });
      toast.success(t("products.deleted"));
      setProductToDelete(null);
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || t("common.error"));
    }
  };

  const handlePostToFacebook = async (product: Product) => {
    if (!currentShopId) return;
    setSharing(true);
    try {
      await postProductToFacebook(currentShopId, product.id, true);
      toast.success("Imechapishwa kwenye Facebook!");
    } catch (err: unknown) {
      console.error("Facebook post failed:", err);
      toast.error("Imeshindwa kuchapisha Facebook.");
    } finally {
      setSharing(false);
      setProductToShare(null);
    }
  };

  const handleEdit = (prod: Product) => {
    setEditingProduct(prod);
    setDetailsQueue([]);
    setForm({
      name: prod.name, categories: prod.categories || [], buyingPrice: String(prod.buyingPrice || ""), sellingPrice: String(prod.sellingPrice || ""),
      moq: String(prod.moq || 1),
      prices: prod.prices || [],
      supplier: prod.supplier || "", sku: prod.sku || "", barcode: prod.barcode || "", brand: prod.brand || "",
      description: prod.description || "", unit: prod.unit || "pcs", weight: prod.weight || "", size: prod.size || "",
      color: prod.color || "", expiryDate: prod.expiryDate || "", status: prod.status || "active", tags: (prod.tags || []).join(", "),
      warranty: prod.warranty || "", taxRate: prod.taxRate || 0, imageUrls: prod.imageUrls || [], storeLocation: prod.storeLocation || "",
      publishToFacebook: prod.publishToFacebook !== false,
      publishToDirectory: prod.publishToDirectory !== false,
      publishToDeliveryApp: prod.publishToDeliveryApp !== false,
      initialStock: 0,
    });
    setDialogOpen(true);
  };

  const handleDuplicate = (p: Product) => {
    setEditingProduct(null);
    setForm({
      name: p.name + " (Duplicate)", categories: normalizeCategories(p), 
      buyingPrice: p.buyingPrice !== undefined && p.buyingPrice !== null ? String(p.buyingPrice).replace(/[^0-9.]/g, "") : "",
      sellingPrice: p.sellingPrice !== undefined && p.sellingPrice !== null ? String(p.sellingPrice).replace(/[^0-9.]/g, "") : "",
      moq: String(p.moq || 1),
      prices: p.prices || [],
      supplier: p.supplier || "",
      sku: "", barcode: "", brand: p.brand || "",
      description: p.description || "", unit: p.unit || "pcs", weight: p.weight || "",
      size: p.size || "", color: p.color || "", expiryDate: p.expiryDate || "",
      status: "active", tags: (p.tags || []).join(", "), warranty: p.warranty || "",
      taxRate: p.taxRate || 0, 
      imageUrls: (p.imageUrls && p.imageUrls.length > 0) ? p.imageUrls : (p.imageUrl ? [p.imageUrl] : []),
      storeLocation: p.storeLocation || "",
      publishToFacebook: p.publishToFacebook !== undefined ? p.publishToFacebook : true,
      publishToDirectory: p.publishToDirectory !== undefined ? p.publishToDirectory : true,
      publishToDeliveryApp: p.publishToDeliveryApp !== undefined ? p.publishToDeliveryApp : true,
      initialStock: 0,
    });
    setDialogOpen(true);
  };

  const profit = (p: Product) => (Number(p.sellingPrice) || 0) - (Number(p.buyingPrice) || 0);
  const profitMargin = (p: Product) => (Number(p.buyingPrice) || 0) > 0 ? ((profit(p) / (Number(p.buyingPrice) || 1)) * 100).toFixed(0) : "0";

  return (
    <div className="space-y-6">
      <ErrorAlert error={productsError} onClear={() => queryClient.resetQueries({ queryKey: productsKeys.all })} />
      <ErrorAlert error={inventoryError} onClear={() => dispatch(clearInventoryError())} />
      <PageHeader
        title={t("products.title")}
        description={t("products.subtitle")}
        actions={
          permissions.canAddProduct && (
            <>
              <Button
                variant="outline"
                className="h-11 flex-1 gap-2 sm:h-10 sm:flex-none"
                onClick={() => setCatalogOpen(true)}
              >
                <PackagePlus className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">{t("catalog.title")}</span>
                <span className="sm:hidden">Katalogi</span>
              </Button>
              <Dialog open={dialogOpen} onOpenChange={(v) => {
                setDialogOpen(v);
                if (!v) {
                  setEditingProduct(null);
                  resetForm();
                  setDetailsQueue([]);
                  setProgress(0);
                  setSubmitting(false); // Ensure submitting is reset if closed manually
                }
              }}>
                <DialogTrigger asChild>
                  <Button disabled={!canAddProduct && !editingProduct} className="h-11 flex-1 gap-2 sm:h-10 sm:flex-none">
                    <Plus className="h-4 w-4 shrink-0" />
                    <span className="hidden sm:inline">{t("products.add")}</span>
                    <span className="sm:hidden">Ongeza</span>
                  </Button>
                </DialogTrigger>
                            <DialogContent className="h-[100dvh] max-h-[100dvh] w-[100vw] max-w-[100vw] overflow-hidden rounded-none bg-background/95 p-4 backdrop-blur-sm grid-rows-[auto_minmax(0,1fr)] sm:h-[95vh] sm:max-h-[95vh] sm:w-[96vw] sm:max-w-[96vw] sm:rounded-3xl sm:p-6">
                <DialogHeader className="flex flex-row items-center justify-between pr-8 border-b pb-4">
                  <div>
                    <DialogTitle className="text-xl sm:text-2xl">{editingProduct ? t("products.editTitle") : t("products.addTitle")}</DialogTitle>
                    <p className="mt-1 text-sm text-muted-foreground">{t("products.formHint")}</p>
                  </div>
                  {!editingProduct && (
                    <div className="ml-auto flex items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setScanOpen(true)}
                        className="flex items-center gap-2 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20"
                      >
                        <ScanLine className="h-4 w-4" />
                        <span className="hidden sm:inline font-bold">{t("products.smartCapture")}</span>
                      </Button>
                    </div>
                  )}
                </DialogHeader>
                <ScanToIntakeDialog
                  isOpen={scanOpen}
                  onClose={() => setScanOpen(false)}
                  shopId={currentShopId}
                  categoryGroups={shopCategoryTree}
                  fbConnected={fbConnected}
                  onSubmitProducts={handleSubmitPhotoRows}
                  onProductDetected={(detected, image) => {
                    const [head, ...rest] = detected;
                    applyDetailsToForm(head, image);
                    if (rest.length > 0) setDetailsQueue(rest);
                  }}
                />
                 <form onSubmit={handleSubmit} className="flex min-h-0 flex-col gap-4">
                  {(submitting || compressing) && <Progress value={compressing ? 100 : progress} className={cn("h-1 shrink-0", compressing && "animate-pulse")} />}
                  {scanFilled && !editingProduct && (
                    <div className="flex shrink-0 items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
                      <ScanLine className="h-4 w-4 shrink-0 text-primary" />
                      <span className="flex-1">{t("products.filledFromScan")}</span>
                      {detailsQueue.length > 0 && (
                        <Badge variant="outline" className="shrink-0">
                          {t("products.scanQueue").replace("{n}", String(detailsQueue.length))}
                        </Badge>
                      )}
                    </div>
                  )}
                  <div className="min-h-0 flex-1 overflow-y-auto">
                  <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
                    {/* MAIN COLUMN */}
                    <div className="space-y-6 lg:col-span-2 xl:col-span-1">
                      
                      {/* GENERAL INFO */}
                      <FormSection
                        id="product-main"
                        title={t("products.sectionGeneral")}
                        icon={<LayoutGrid className="h-5 w-5" />}
                        errorCount={["name", "brand", "categories", "supplier"].filter((f) => fieldErrors[f]).length}
                      >
                        <FieldGrid cols={2}>
                          <Field
                            id="product-name"
                            label={t("products.name")}
                            required
                            error={fieldErrors.name}
                          >
                            <Input
                              value={form.name}
                              onChange={(e) => setForm({ ...form, name: e.target.value })}
                              onBlur={() => sayProblem("name", form.name.trim() ? "" : t("products.errName"))}
                              autoComplete="off"
                              className="min-h-11 rounded-xl bg-background text-base"
                            />
                          </Field>
                          <Field id="product-brand" label={t("products.brand")}>
                            <Input
                              value={form.brand}
                              onChange={(e) => setForm({ ...form, brand: e.target.value })}
                              autoComplete="off"
                              className="min-h-11 rounded-xl bg-background text-base"
                            />
                          </Field>
                        </FieldGrid>

                        <FieldGrid cols={2}>
                          <Field id="product-category" label={t("products.category")} required error={fieldErrors.categories} wire={false}>
                            <Popover>
                              <PopoverTrigger asChild>
                                <Button
                                  variant="outline"
                                  {...fieldA11y("product-category", { error: fieldErrors.categories })}
                                  className="min-h-11 w-full justify-start rounded-xl bg-background py-2 text-left text-base font-normal"
                                >
                                  {form.categories.length > 0 ? (
                                    <div className="flex flex-wrap gap-1">
                                      {form.categories.map(c => (
                                        <Badge key={c} variant="secondary" className="mr-1 mb-1">{getCategoryName(c)}</Badge>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-muted-foreground">{t("products.category")}</span>
                                  )}
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent className="w-[min(20rem,92vw)] p-0" align="start">
                                <Command>
                                  <CommandInput placeholder={t("products.searchCategories")} />
                                  <CommandList>
                                    <CommandEmpty>{t("products.noCategories")}</CommandEmpty>
                                    {shopCategoryTree.map((group) => (
                                      <CommandGroup key={group.id} heading={group.name}>
                                        {group.children?.map(cat => (
                                          <CommandItem
                                            key={cat.id}
                                            onSelect={() => {
                                              const isSelected = form.categories.includes(cat.id);
                                              setForm(f => {
                                                const newCats = isSelected ? f.categories.filter(id => id !== cat.id) : [...f.categories, cat.id];
                                                return { ...f, categories: newCats };
                                              });
                                              if (!isSelected) sayProblem("categories");
                                            }}
                                          >
                                            <div className={cn("mr-2 flex h-4 w-4 items-center justify-center rounded-sm border border-primary", form.categories.includes(cat.id) ? "bg-primary text-primary-foreground" : "opacity-50 [&_svg]:invisible")}>
                                              <Check className={cn("h-4 w-4")} />
                                            </div>
                                            {cat.name}
                                          </CommandItem>
                                        ))}
                                      </CommandGroup>
                                    ))}
                                  </CommandList>
                                </Command>
                              </PopoverContent>
                            </Popover>
                          </Field>
                          <Field id="product-supplier" label={t("products.supplier")} wire={false}>
                            <Select value={form.supplier} onValueChange={(v) => setForm({ ...form, supplier: v })}>
                              <SelectTrigger {...fieldA11y("product-supplier")} className="min-h-11 rounded-xl bg-background text-base">
                                <SelectValue placeholder={t("products.chooseSupplier")} />
                              </SelectTrigger>
                              <SelectContent>
                                {suppliers.map(s => (
                                  <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </Field>
                        </FieldGrid>

                        <Field id="product-description" label={t("products.description")}>
                          <Textarea
                            value={form.description}
                            onChange={(e) => setForm({ ...form, description: e.target.value })}
                            rows={3}
                            className="rounded-xl bg-background text-base"
                          />
                        </Field>
                      </FormSection>

                      {/* IMAGES */}
                      <FormSection id="product-images" title={t("products.photos")} icon={<Images className="h-5 w-5" />}>
                        <p className="-mt-1 text-xs text-muted-foreground">{t("products.photosHint")}</p>

                        <input ref={fileInputRef} type="file" accept="image/*" multiple onChange={handleFileChange} className="hidden" />
                        <div className="grid grid-cols-4 gap-3 sm:grid-cols-6 xl:grid-cols-4">
                           {form.imageUrls.map((url, i) => (
                             <div key={i} className="group relative aspect-square">
                                <ProfessionalImage src={url} className="h-full w-full rounded-xl border object-cover shadow-sm" />
                                {/* A hover-only control does not exist on a phone, and a rep who uploaded
                                    the wrong photo needs it most there. */}
                                <button
                                  type="button"
                                  onClick={() => removeImage(i)}
                                  aria-label={t("products.removePhoto")}
                                  className="absolute -right-1 -top-1 z-20 flex h-10 w-10 items-center justify-center rounded-full border-2 border-background bg-destructive text-white shadow-lg transition-colors hover:bg-destructive/90"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                             </div>
                           ))}
                            <Button type="button" variant="outline" onClick={() => fileInputRef.current?.click()} disabled={compressing} className="aspect-square h-auto border-dashed border-2 flex flex-col items-center justify-center gap-1 p-0 hover:bg-primary/5 hover:border-primary/50 transition-colors rounded-xl bg-background">
                               {compressing ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5 text-muted-foreground" />}
                               <span className="text-[10px] text-muted-foreground font-medium">{compressing ? t("products.uploading") : t("products.existingPhotos")}</span>
                            </Button>
                            <Button type="button" variant="outline" onClick={() => setIsCameraOpen(true)} disabled={compressing} className="aspect-square h-auto border-dashed border-2 flex flex-col items-center justify-center gap-1 p-0 hover:bg-primary/5 hover:border-primary/50 transition-colors rounded-xl bg-background">
                               <Camera className="h-5 w-5 text-muted-foreground" />
                               <span className="text-[10px] text-muted-foreground font-medium">{t("products.takePhoto")}</span>
                            </Button>
                         </div>
                         <CameraCapture
                            isOpen={isCameraOpen}
                            onClose={() => setIsCameraOpen(false)}
                            onCapture={async (dataUrl) => {
                              setIsCameraOpen(false);
                              setCompressing(true);
                              try {
                                const compressed = await compressImage(dataUrl, { quality: 0.6, maxWidth: 1000 });
                                setForm((f) => ({ ...f, imageUrls: [...f.imageUrls, compressed] }));
                              } catch (err) {
                                console.error("Compression failed:", err);
                                setForm((f) => ({ ...f, imageUrls: [...f.imageUrls, dataUrl] }));
                              } finally {
                                setCompressing(false);
                              }
                            }}
                            title={t("products.takePhotoTitle")}
                         />
                      </FormSection>
                    </div>

                    {/* PRICING COLUMN */}
                    <div className="space-y-6">
                      
                      {/* PRICING & INVENTORY */}
                      <FormSection
                        id="product-prices"
                        title={t("products.pricing")}
                        icon={<Coins className="h-5 w-5" />}
                        errorCount={["buyingPrice", "sellingPrice"].filter((f) => fieldErrors[f]).length}
                      >
                        <FieldGrid cols={2}>
                          <MoneyField
                            id="product-buyingPrice"
                            label={t("products.buyingPrice")}
                            required
                            value={priceText(form.buyingPrice)}
                            error={fieldErrors.buyingPrice}
                            onValueChange={(v) => { setForm({ ...form, buyingPrice: v }); if (amountValue(v) > 0) sayProblem("buyingPrice"); }}
                            onBlur={() => sayProblem("buyingPrice", amountValue(String(form.buyingPrice)) > 0 ? "" : t("products.errBuyingPrice"))}
                          />
                          <MoneyField
                            id="product-sellingPrice"
                            label={t("products.sellingPrice")}
                            required
                            value={priceText(form.sellingPrice)}
                            error={fieldErrors.sellingPrice}
                            onValueChange={(v) => { setForm({ ...form, sellingPrice: v }); if (amountValue(v) > 0) sayProblem("sellingPrice"); }}
                            onBlur={() => sayProblem("sellingPrice", amountValue(String(form.sellingPrice)) > 0 ? "" : t("products.errSellingPrice"))}
                          />
                        </FieldGrid>

                        {!editingProduct && (
                          <FieldGrid cols={2}>
                            <NumberField
                              id="product-initialStock"
                              label={t("products.initialStock")}
                              inputMode="numeric"
                              value={priceText(form.initialStock)}
                              hint={t("products.initialStockHint")}
                              onValueChange={(v) => setForm({ ...form, initialStock: v })}
                            />
                            <Field id="product-unit" label={t("products.unit")} wire={false}>
                              <Select value={form.unit} onValueChange={(v) => setForm({ ...form, unit: v })}>
                                <SelectTrigger {...fieldA11y("product-unit")} className="min-h-11 rounded-xl bg-background text-base">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {units.map((u) => <SelectItem key={u} value={u}>{unitLabel(u, t)}</SelectItem>)}
                                </SelectContent>
                              </Select>
                            </Field>
                          </FieldGrid>
                        )}
                        {editingProduct && (
                          <Field id="product-unit" label={t("products.unit")} wire={false}>
                            <Select value={form.unit} onValueChange={(v) => setForm({ ...form, unit: v })}>
                              <SelectTrigger {...fieldA11y("product-unit")} className="min-h-11 rounded-xl bg-background text-base">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {units.map((u) => <SelectItem key={u} value={u}>{unitLabel(u, t)}</SelectItem>)}
                              </SelectContent>
                            </Select>
                          </Field>
                        )}
                        
                        {permissions.canViewDashboardProfit && amountValue(form.buyingPrice) > 0 && amountValue(form.sellingPrice) > 0 && (
                          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-xl bg-primary/5 border border-primary/10 text-sm">
                            <span className="text-muted-foreground">{t("products.profit")}:</span>
                            <span className={`font-black ${amountValue(form.sellingPrice) - amountValue(form.buyingPrice) > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}`}>
                              {formatTZS(amountValue(form.sellingPrice) - amountValue(form.buyingPrice))}
                            </span>
                            <span className="text-muted-foreground mx-2">|</span>
                            <span className="text-muted-foreground">{t("products.margin")}:</span>
                            <span className="font-bold text-foreground">
                              {((amountValue(form.sellingPrice) - amountValue(form.buyingPrice)) / amountValue(form.buyingPrice) * 100).toFixed(0)}%
                            </span>
                          </div>
                        )}

                        <div className="border-t border-border/50 pt-4">
                          <p className="mb-2 text-xs font-black uppercase tracking-widest text-muted-foreground">
                            {t("products.tiersHeading")}
                          </p>
                          <NumberField
                            id="product-moq"
                            label={t("products.minOrderQty")}
                            inputMode="numeric"
                            value={priceText(form.moq)}
                            hint={t("products.minOrderQtyHint")}
                            className="max-w-56 pb-1"
                            onValueChange={(v) => setForm({ ...form, moq: v })}
                          />
                          <div className="mt-3 space-y-2">
                            {(form.prices || []).map((pRecord, pIdx) => (
                              <div key={pIdx} className="rounded-xl border border-border/50 bg-background p-3">
                                <div className="grid grid-cols-1 items-end gap-x-3 gap-y-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                                  <Field id={`product-tier-type-${pIdx}`} label={t("products.tierType")} wire={false}>
                                    <Select
                                      value={pRecord.type}
                                      onValueChange={(val) => {
                                        const updated = [...(form.prices || [])];
                                        updated[pIdx] = { ...updated[pIdx], type: val };
                                        setForm({ ...form, prices: updated });
                                      }}
                                    >
                                      <SelectTrigger {...fieldA11y(`product-tier-type-${pIdx}`)} className="min-h-11 rounded-xl bg-background text-base">
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="wholesale">{t("products.tierWholesale")}</SelectItem>
                                        <SelectItem value="corporate">{t("products.tierCorporate")}</SelectItem>
                                        <SelectItem value="promotional">{t("products.tierPromo")}</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  </Field>
                                  <MoneyField
                                    id={`product-tier-price-${pIdx}`}
                                    label={t("products.tierPrice")}
                                    value={priceText(pRecord.price)}
                                    onValueChange={(v) => {
                                      const updated = [...(form.prices || [])];
                                      updated[pIdx] = { ...updated[pIdx], price: v };
                                      setForm({ ...form, prices: updated });
                                    }}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const updated = (form.prices || []).filter((_, idx) => idx !== pIdx);
                                      setForm({ ...form, prices: updated });
                                    }}
                                    aria-label={t("products.removeTier")}
                                    className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border/60 px-3 text-xs font-bold text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:w-11 sm:px-0"
                                  >
                                    <X className="h-4 w-4" />
                                    <span className="sm:hidden">{t("products.removeTier")}</span>
                                  </button>
                                </div>
                              </div>
                            ))}

                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => {
                                const currentPrices = form.prices || [];
                                const typesUsed = currentPrices.map(p => p.type);
                                let nextType = "wholesale";
                                if (typesUsed.includes("wholesale")) nextType = "corporate";
                                if (typesUsed.includes("corporate")) nextType = "promotional";
                                setForm({ ...form, prices: [...currentPrices, { type: nextType, price: "" }] });
                              }}
                              className="min-h-11 w-full rounded-xl border-2 border-dashed bg-background text-sm font-bold"
                            >
                              {t("products.addTier")}
                            </Button>
                          </div>
                        </div>
                      </FormSection>
                    </div>

                      {/* DETAILS COLUMN */}
                      <div className="space-y-6">
                      {/* ADVANCED */}
                      <FormSection
                        id="product-extras"
                        title={t("products.sectionAdvanced")}
                        icon={<Box className="h-5 w-5" />}
                        collapsible
                        defaultOpen={Boolean(editingProduct && (form.sku || form.barcode || form.storeLocation))}
                        errorCount={["sku", "barcode", "storeLocation"].filter((f) => fieldErrors[f]).length}
                      >
                        <FieldGrid cols={2}>
                          <Field
                            id="product-sku"
                            label={t("products.sku")}
                            hint={t("products.skuHint")}
                          >
                            <Input
                              value={form.sku}
                              onChange={(e) => setForm({ ...form, sku: e.target.value })}
                              autoComplete="off"
                              className="min-h-11 rounded-xl bg-background text-base font-mono"
                            />
                          </Field>
                          <BarcodeField
                            id="product-barcode"
                            label={t("products.barcode")}
                            value={form.barcode}
                            expectedLength={13}
                            error={fieldErrors.barcode}
                            onScan={() => {
                              setBarcodeScanNonce((n) => n + 1);
                              setBarcodeScanOpen(true);
                            }}
                            onValueChange={(raw) => setForm({ ...form, barcode: raw })}
                          />
                        </FieldGrid>
                        <Field id="product-storeLocation" label={t("products.location")} hint={t("products.locationHint")}>
                          <Input
                            value={form.storeLocation}
                            onChange={(e) => setForm({ ...form, storeLocation: e.target.value })}
                            placeholder={t("products.locationExample")}
                            autoComplete="off"
                            className="min-h-11 rounded-xl bg-background text-base"
                          />
                        </Field>
                      </FormSection>

                      {/* PUBLISHING */}
                      <FormSection
                        id="product-publishing"
                        title={t("products.sectionPublishing")}
                        icon={<Share2 className="h-5 w-5" />}
                        collapsible
                        defaultOpen={false}
                      >
                        <div className="space-y-3">
                          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/50 bg-background p-3 hover:border-primary/30">
                            <span className="flex min-w-0 items-center gap-3">
                              <Store className="h-5 w-5 shrink-0 text-primary" />
                              <span className="min-w-0">
                                <span className="block text-sm font-bold leading-tight">{t("intake.publishDirectoryTitle")}</span>
                                <span className="block text-xs leading-tight text-muted-foreground">{t("intake.publishDirectoryDesc")}</span>
                              </span>
                            </span>
                            <Switch
                              id="product-publish-directory"
                              className="shrink-0"
                              checked={form.publishToDirectory}
                              onCheckedChange={(checked) => setForm({ ...form, publishToDirectory: checked })}
                            />
                          </label>

                          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/50 bg-background p-3 hover:border-primary/30">
                            <span className="flex min-w-0 items-center gap-3">
                              <Package className="h-5 w-5 shrink-0 text-primary" />
                              <span className="min-w-0">
                                <span className="block text-sm font-bold leading-tight">{t("intake.publishDeliveryTitle")}</span>
                                <span className="block text-xs leading-tight text-muted-foreground">{t("intake.publishDeliveryDesc")}</span>
                              </span>
                            </span>
                            <Switch
                              id="product-publish-delivery"
                              className="shrink-0"
                              checked={form.publishToDeliveryApp}
                              onCheckedChange={(checked) => setForm({ ...form, publishToDeliveryApp: checked })}
                            />
                          </label>

                          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/50 bg-background p-3 hover:border-[#1877F2]/50">
                            <span className="flex min-w-0 items-center gap-3">
                              <Facebook className="h-5 w-5 shrink-0 text-[#1877F2]" />
                              <span className="min-w-0">
                                <span className="block text-sm font-bold leading-tight text-[#1877F2]">{t("intake.publishFacebookTitle")}</span>
                                <span className="block text-xs leading-tight text-muted-foreground">{t("intake.publishFacebookDesc")}</span>
                              </span>
                            </span>
                            <Switch
                              id="product-publish-facebook"
                              className="shrink-0"
                              checked={form.publishToFacebook}
                              onCheckedChange={(checked) => {
                                if (!fbConnected) {
                                  toast.error(t("social.connectFirst") || "Please connect your Facebook account in the Social tab first.");
                                  return;
                                }
                                setForm({ ...form, publishToFacebook: checked });
                              }}
                            />
                          </label>
                        </div>
                      </FormSection>

                    </div>
                  </div>
                  </div>

                  {/* FORM ACTIONS */}
                  <div className="flex shrink-0 flex-col gap-3 border-t border-border/40 pt-4 sm:flex-row">
                    <Button type="submit" className="min-h-11 flex-1 rounded-xl text-base font-bold" disabled={submitting || compressing}>
                      {submitting ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : (editingProduct ? t("products.update") : t("common.add"))}
                    </Button>
                    {!editingProduct && (
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-11 flex-1 rounded-xl px-6 font-bold sm:flex-none"
                        disabled={submitting || compressing}
                        onClick={async () => {
                          const fakeEvent = { preventDefault: () => {} } as React.FormEvent;
                          await handleSubmit(fakeEvent, true);
                        }}
                      >
                        <Plus className="mr-2 h-4 w-4" />
                        {t("products.addAnother")}
                      </Button>
                    )}
                  </div>
                  {barcodeScanOpen && (
                    <BarcodeScanner
                      key={barcodeScanNonce}
                      isOpen
                      onClose={() => setBarcodeScanOpen(false)}
                      onResult={(code) => {
                        setForm({ ...form, barcode: code.replace(/[^\w-]/g, "") });
                        setBarcodeScanOpen(false);
                      }}
                      title={t("products.scanBarcodeTitle")}
                    />
                  )}
                </form>
              </DialogContent>

            </Dialog>
            </>
          )
        }
      />

      {/* KPI Dashboard */}
      {currentShopId && !isInitialLoad && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{t("products.kpi.totalProducts" as any) || "Bidhaa Zote"}</CardTitle>
              <Package className="h-4 w-4 text-orange-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{totalProductsCount}</div>
              <p className="text-xs text-muted-foreground">{t("products.kpi.productTypes" as any) || "Aina za bidhaa zinazouzwa"}</p>
            </CardContent>
          </Card>

          <Card className="shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{t("products.kpi.totalStock" as any) || "Jumla ya Bidhaa"}</CardTitle>
              <TrendingUp className="h-4 w-4 text-emerald-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{totalStockCount}</div>
              <p className="text-xs text-muted-foreground">{t("products.kpi.totalPieces" as any) || "Jumla ya vipande vyote"}</p>
            </CardContent>
          </Card>

          <Card className="shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{t("products.kpi.lowStock" as any) || "Pungufu / Mwisho"}</CardTitle>
              <AlertTriangle className="h-4 w-4 text-amber-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {outOfStockCount} <span className="text-xs font-medium text-muted-foreground">/{lowStockCount} low</span>
              </div>
              <p className="text-xs text-muted-foreground">{t("products.kpi.lowStockDesc" as any) || "Bidhaa zilizoisha au chache"}</p>
            </CardContent>
          </Card>

          <Card className="shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{t("products.kpi.storeValue" as any) || "Thamani ya Duka"}</CardTitle>
              <Coins className="h-4 w-4 text-blue-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{formatTZS(totalInventoryValue)}</div>
              <p className="text-xs text-muted-foreground">{t("products.kpi.storeValueDesc" as any) || "Thamani ya mtaji"}</p>
            </CardContent>
          </Card>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 fade-in-up" style={{ animationDelay: "100ms" }}>
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative w-full max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input placeholder={t("products.searchPlaceholder")} className="pl-9 bg-muted/50 border-none focus-visible:ring-1" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="w-auto min-w-[160px] justify-between glass-card text-left font-normal border-dashed">
                {selectedFilters.length > 0 ? (
                  <div className="flex gap-1 overflow-hidden truncate">
                    <Badge variant="secondary" className="rounded-sm px-1 font-normal text-xs">{selectedFilters.length} selected</Badge>
                  </div>
                ) : (
                  <span className="text-muted-foreground">{t("products.allCategories")}</span>
                )}
                <ChevronDown className="h-4 w-4 opacity-50 ml-2" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-[200px] p-0" align="start">
              <Command>
                <CommandInput placeholder="Filter..." />
                <CommandList>
                  <CommandEmpty>No results found.</CommandEmpty>
                  <CommandGroup>
                    <CommandItem
                      onSelect={() => setSelectedFilters([])}
                      className="font-bold cursor-pointer"
                    >
                      Clear All
                    </CommandItem>
                  </CommandGroup>
                  {activeCategoryTree.map((group) => (
                    <CommandGroup key={group.id} heading={group.name}>
                      {group.children?.map(cat => (
                        <CommandItem
                          key={cat.id}
                          onSelect={() => {
                            setSelectedFilters(prev => {
                              const isSelected = prev.includes(cat.id);
                              return isSelected ? prev.filter(id => id !== cat.id) : [...prev, cat.id];
                            });
                          }}
                        >
                          <div className={cn("mr-2 flex h-4 w-4 items-center justify-center rounded-sm border border-primary", selectedFilters.includes(cat.id) ? "bg-primary text-primary-foreground" : "opacity-50 [&_svg]:invisible")}>
                            <Check className={cn("h-4 w-4")} />
                          </div>
                          {cat.name}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  ))}
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        </div>

        {/* View Mode Toggle */}
        <div className="flex items-center bg-muted/50 rounded-xl p-1 border border-border/40 shrink-0 shadow-sm">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setViewMode("grid")}
            aria-label={t("common.viewGrid")}
            aria-pressed={viewMode === "grid"}
            title={t("common.viewGrid")}
            className={cn(
              "h-11 w-11 rounded-lg transition-all",
              viewMode === "grid" ? "bg-background text-primary shadow-sm" : "text-muted-foreground hover:text-foreground hover:bg-muted"
            )}
          >
            <LayoutGrid className="h-5 w-5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setViewMode("table")}
            aria-label={t("common.viewTable")}
            aria-pressed={viewMode === "table"}
            title={t("common.viewTable")}
            className={cn(
              "h-11 w-11 rounded-lg transition-all",
              viewMode === "table" ? "bg-background text-primary shadow-sm" : "text-muted-foreground hover:text-foreground hover:bg-muted"
            )}
          >
            <List className="h-5 w-5" />
          </Button>
        </div>
      </div>

      {/* Quick Category Filtering Pills */}
      {currentShopId && !productsLoading && (
        <div className="-mx-1 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="inline-flex w-max items-center gap-1 rounded-lg bg-muted/50 p-1">
            {([{ id: "__all", name: "Zote (All)" }, ...quickCategories] as { id: string; name: string }[]).map((cat) => {
              const isSelected = cat.id === "__all" ? selectedFilters.length === 0 : selectedFilters.includes(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => (cat.id === "__all" ? setSelectedFilters([]) : toggleQuickCategory(cat.id))}
                  className={cn(
                    "relative whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-all duration-200",
                    isSelected ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <span>{cat.name}</span>
                  {isSelected && (
                    <motion.span
                      layoutId="products-cat-underline"
                      className="absolute inset-x-2 -bottom-0.5 h-0.5 rounded-full bg-primary"
                      transition={{ type: "spring", stiffness: 380, damping: 30 }}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!currentShopId ? (
        <div className="stat-card text-center py-12">
          <Package className="mx-auto h-12 w-12 text-muted-foreground/30 mb-3" />
          <p className="text-muted-foreground">{t("products.addShopFirst")}</p>
        </div>
      ) : isInitialLoad ? (
        <div className="rounded-xl border bg-card shadow-sm">
          <PageLoader label={t("common.loading" as any) || "Inapakia"} />
        </div>

      ) : (
        <div className="space-y-4">
          {filtered.length === 0 ? (
            <div className="stat-card text-center py-12">
              <Package className="mx-auto h-12 w-12 text-muted-foreground/30 mb-3" />
              <p className="text-muted-foreground">{t("products.noProducts")}</p>
            </div>
          ) : viewMode === "grid" ? (
            /* Modern Grid View */
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              {filtered.map((p, idx) => {
                const stock = getProductStock(p.id);
                const qty = stock?.quantity || 0;
                const min = stock?.minStock || 5;
                const isLowStock = qty <= min && qty > 0;
                const isOutOfStock = qty === 0;
                const displayImage = p.imageUrls?.[0] || p.imageUrl;

                return (
                  <div 
                    key={p.id} 
                    className="group relative flex flex-col rounded-2xl border border-border/40 bg-card overflow-hidden transition-all duration-300 hover:shadow-xl hover:shadow-primary/5 hover:border-primary/30 fade-in-up"
                    style={{ animationDelay: `${(idx % 10) * 40}ms` }}
                  >
                    {/* Image Container */}
                    <div className="relative aspect-square w-full overflow-hidden bg-muted">
                      <ProfessionalImage
                        src={displayImage}
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                      
                      {/* Badges overlay */}
                      <div className="absolute top-2 left-2 flex flex-col gap-1 z-10">
                        {isOutOfStock ? (
                          <span className="bg-destructive text-destructive-foreground text-[8px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md shadow-sm">
                            {t("products.badgeNoStock")}
                          </span>
                        ) : isLowStock ? (
                          <span className="bg-amber-500 text-white text-[8px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md shadow-sm">
                            {t("products.badgeLowStock")}
                          </span>
                        ) : (
                          <span className="bg-emerald-500 text-white text-[8px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md shadow-sm">
                            {t("products.badgeInStock")}
                          </span>
                        )}
                      </div>

                      {/* Desktop action overlay (hover state) */}
                      <div className="absolute inset-0 bg-background/85 backdrop-blur-[2px] opacity-0 group-hover:opacity-100 transition-all duration-300 flex flex-col items-center justify-center gap-2 z-20">
                        <div className="flex gap-1.5">
                          <button
                            onClick={() => setDetailProduct(p)}
                            className="p-2 bg-background hover:bg-muted text-foreground hover:text-primary rounded-xl transition-all hover:scale-105 shadow-sm border border-border/40"
                            title={t("products.view")}
                            aria-label={`${t("products.view")}: ${p.name}`}
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          {p.requiresImei && (
                            <button
                              onClick={() => setSerialsProduct(p)}
                              className="p-2 bg-background hover:bg-muted text-foreground hover:text-primary rounded-xl transition-all hover:scale-105 shadow-sm border border-border/40"
                              title={t("serials.title")}
                              aria-label={`${t("serials.title")}: ${p.name}`}
                            >
                              <ScanLine className="h-4 w-4" />
                            </button>
                          )}
                          {permissions.canEditProduct && (
                            <button
                              onClick={() => handleEdit(p)}
                              className="p-2 bg-background hover:bg-muted text-foreground hover:text-primary rounded-xl transition-all hover:scale-105 shadow-sm border border-border/40"
                              title={t("common.edit")}
                              aria-label={`${t("common.edit")}: ${p.name}`}
                            >
                              <Edit className="h-4 w-4" />
                            </button>
                          )}
                          {permissions.canAddProduct && (
                            <button
                              onClick={() => handleDuplicate(p)}
                              className="p-2 bg-background hover:bg-muted text-foreground hover:text-primary rounded-xl transition-all hover:scale-105 shadow-sm border border-border/40"
                              title={t("products.duplicate")}
                              aria-label={`${t("products.duplicate")}: ${p.name}`}
                            >
                              <Copy className="h-4 w-4" />
                            </button>
                          )}
                          {permissions.canDeleteProduct && (
                            <button
                              onClick={() => setProductToDelete(p)}
                              className="p-2 bg-destructive/10 text-destructive hover:bg-destructive hover:text-white rounded-xl transition-all hover:scale-105 shadow-sm border border-destructive/20"
                              title={t("common.delete")}
                              aria-label={`${t("common.delete")}: ${p.name}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>

                        <div className="flex gap-1.5 mt-0.5">
                          {currentShop && (
                            <AIAdGeneratorDialog 
                              shop={currentShop} 
                              product={p} 
                              trigger={
                                <button
                                  className="px-2.5 py-1 bg-background hover:bg-primary hover:text-primary-foreground text-foreground rounded-xl flex items-center gap-1 transition-all hover:scale-105 shadow-sm border border-border/40 text-[10px] font-bold"
                                  title={t("products.aiAd")}
                                  aria-label={`${t("products.aiAd")}: ${p.name}`}
                                >
                                  <Sparkles className="h-3 w-3 text-primary group-hover:text-primary-foreground" /> {t("products.aiAdShort")}
                                </button>
                              }
                            />
                          )}

                          {fbConnected && (
                            <button
                              onClick={() => setProductToShare(p)}
                              className="p-2 bg-background hover:bg-[#1877F2]/10 text-[#1877F2] rounded-xl transition-all hover:scale-105 shadow-sm border border-border/40"
                              title={t("products.postFacebook")} aria-label={`${t("products.postFacebook")}: ${p.name}`}
                            >
                              <Facebook className="h-4 w-4" />
                            </button>
                          )}
                          {ttConnected && (
                            <button
                              onClick={() => setProductToShareTikTok(p)}
                              className="p-2 bg-background hover:bg-black/10 dark:hover:bg-white/10 text-foreground rounded-xl transition-all hover:scale-105 shadow-sm border border-border/40"
                              title={t("products.postTikTok")} aria-label={`${t("products.postTikTok")}: ${p.name}`}
                            >
                              <TikTokIcon className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Product Info */}
                    <div className="p-3 flex flex-col flex-1 gap-1 border-t border-border/20">
                      <h3 className="font-bold text-xs sm:text-sm line-clamp-1 group-hover:text-primary transition-colors text-foreground">{p.name}</h3>
                      <p className="text-[10px] text-muted-foreground truncate">
                        {normalizeCategories(p).map(getCategoryName).join(", ") || "Generali"}
                      </p>
                      
                      <div className="flex items-center justify-between gap-1 mt-auto pt-1.5 border-t border-border/10">
                        <span className="text-primary font-black text-xs sm:text-sm tracking-tight">
                          {formatTZS(p.sellingPrice)}
                        </span>
                        <span className={cn(
                          "text-[9px] sm:text-[10px] font-bold px-2 py-0.5 rounded-full",
                          isOutOfStock ? "bg-rose-500/10 text-rose-600 dark:text-rose-400" :
                          isLowStock ? "bg-amber-500/10 text-amber-600 dark:text-amber-400" :
                          "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                        )}>
                          {qty} {p.unit || "pcs"}
                        </span>
                      </div>
                    </div>

                    {/* Touch action row (mobile only) */}
                    <div className="flex border-t border-border/30 md:hidden bg-muted/20">
                      <button onClick={() => setDetailProduct(p)} aria-label={`${t("products.view")}: ${p.name}`} className="flex min-h-11 flex-1 items-center justify-center border-r border-border/30 text-muted-foreground hover:text-primary"><Eye className="h-4 w-4" /></button>
                      {p.requiresImei && (
                        <button onClick={() => setSerialsProduct(p)} aria-label={`${t("serials.title")}: ${p.name}`} className="flex min-h-11 flex-1 items-center justify-center border-r border-border/30 text-muted-foreground hover:text-primary"><ScanLine className="h-4 w-4" /></button>
                      )}
                      {permissions.canEditProduct && (
                        <button onClick={() => handleEdit(p)} aria-label={`${t("common.edit")}: ${p.name}`} className="flex min-h-11 flex-1 items-center justify-center border-r border-border/30 text-muted-foreground hover:text-primary"><Edit className="h-4 w-4" /></button>
                      )}
                      {permissions.canAddProduct && (
                        <button onClick={() => handleDuplicate(p)} aria-label={`${t("products.duplicate")}: ${p.name}`} className="flex min-h-11 flex-1 items-center justify-center border-r border-border/30 text-muted-foreground hover:text-primary"><Copy className="h-4 w-4" /></button>
                      )}
                      {currentShop && (
                        <AIAdGeneratorDialog 
                          shop={currentShop} 
                          product={p} 
                          trigger={
                            <button aria-label={`${t("products.aiAd")}: ${p.name}`} className="flex min-h-11 flex-1 items-center justify-center text-primary/80 hover:text-primary"><Sparkles className="h-4 w-4" /></button>
                          }
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* Refined Table View */
            <div className="rounded-xl border bg-card overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
              <table className="w-full text-sm text-left [&_th]:whitespace-nowrap [&_td]:whitespace-nowrap">
                <thead className="sticky top-0 z-10 text-xs text-muted-foreground bg-muted/50 backdrop-blur uppercase">
                  <tr>
                    <th className="px-4 py-3 font-medium w-12 text-center"></th>
                    <th className="px-4 py-3 font-medium">{t("sales.product")}</th>
                    <th className="px-4 py-3 font-medium">{t("products.category")}</th>
                    <th className="px-4 py-3 font-medium text-right">{t("products.sellingPriceShort")}</th>
                    <th className="px-4 py-3 font-medium text-right">{t("products.stock")}</th>
                    <th className="px-4 py-3 font-medium text-right">{t("products.actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filtered.map((p, i) => {
                    const stock = getProductStock(p.id);
                    const qty = stock?.quantity || 0;
                    const min = stock?.minStock || 5;
                    const isLowStock = qty <= min && qty > 0;
                    const isOutOfStock = qty === 0;
                    const displayImage = p.imageUrls?.[0] || p.imageUrl;
                    return (
                      <motion.tr
                        key={p.id}
                        layout
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.28, delay: Math.min(i, 12) * 0.03, ease: [0.22, 1, 0.36, 1] }}
                        className="group relative transition-colors duration-200 hover:bg-primary/5"
                      >

                        <td className="relative py-2 px-1 text-center"><span className="absolute left-0 top-1/2 h-0 w-[3px] -translate-y-1/2 rounded-r-full bg-primary transition-all duration-300 group-hover:h-3/5" />
                          <div className="h-10 w-10 rounded-lg overflow-hidden border mx-auto relative shadow-sm group-hover:scale-110 transition-transform">
                            <ProfessionalImage src={displayImage} />
                            {(p.imageUrls?.length || 0) > 1 && (
                              <div className="absolute bottom-0 right-0 bg-black/70 text-white text-[7px] px-1 font-black backdrop-blur-sm z-10 leading-relaxed">+{p.imageUrls!.length - 1}</div>
                            )}
                          </div>
                        </td>
                        <td className="py-4 font-bold text-foreground">
                          <div>{p.name}</div>
                          {(p.sku || p.brand) && (
                            <div className="text-[10px] text-muted-foreground font-normal flex gap-2">
                              {p.sku && <span>SKU: {p.sku}</span>}
                              {p.brand && <span>Brand: {p.brand}</span>}
                            </div>
                          )}
                        </td>
                        <td className="py-4 text-muted-foreground font-medium text-xs max-w-[150px] truncate">
                          {normalizeCategories(p).map(getCategoryName).join(", ")}
                        </td>
                        <td className="py-4 text-right font-black text-primary">{formatTZS(p.sellingPrice)}</td>
                        <td className="py-4 text-right">
                          <span className={cn(
                            "inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-black",
                            isOutOfStock ? "bg-rose-500/10 text-rose-600 dark:text-rose-400" :
                            isLowStock ? "bg-amber-500/10 text-amber-600 dark:text-amber-400" :
                            "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                          )}>
                            {qty} {p.unit || "pcs"}
                          </span>
                        </td>
                        <td className="py-4 text-right">
                          <div className="flex justify-end gap-1">
                            <button onClick={() => setDetailProduct(p)} className="flex min-h-11 min-w-11 items-center justify-center rounded-md border shadow-sm transition-all hover:bg-background hover:text-primary" title={t("products.view")} aria-label={`${t("products.view")}: ${p.name}`}><Eye className="h-4 w-4" /></button>
                            {p.requiresImei && (
                              <button onClick={() => setSerialsProduct(p)} className="flex min-h-11 min-w-11 items-center justify-center rounded-md border shadow-sm transition-all hover:bg-background hover:text-primary" title={t("serials.title")} aria-label={`${t("serials.title")}: ${p.name}`}><ScanLine className="h-4 w-4" /></button>
                            )}
                            {permissions.canEditProduct && (
                              <button onClick={() => handleEdit(p)} className="flex min-h-11 min-w-11 items-center justify-center rounded-md border shadow-sm transition-all hover:bg-background hover:text-primary" title={t("common.edit")} aria-label={`${t("common.edit")}: ${p.name}`}><Edit className="h-4 w-4" /></button>
                            )}
                            {permissions.canAddProduct && (
                              <button onClick={() => handleDuplicate(p)} className="flex min-h-11 min-w-11 items-center justify-center rounded-md border shadow-sm transition-all hover:bg-background hover:text-primary" title={t("products.duplicate")} aria-label={`${t("products.duplicate")}: ${p.name}`}><Copy className="h-4 w-4" /></button>
                            )}
                            {permissions.canDeleteProduct && (
                              <button onClick={() => setProductToDelete(p)} className="flex min-h-11 min-w-11 items-center justify-center rounded-md border border-destructive/20 text-destructive shadow-sm transition-all hover:bg-destructive/10" title={t("common.delete")} aria-label={`${t("common.delete")}: ${p.name}`}><Trash2 className="h-4 w-4" /></button>
                            )}
                            {currentShop && (
                              <AIAdGeneratorDialog 
                                shop={currentShop} 
                                product={p} 
                                trigger={
                                  <button className="flex min-h-11 min-w-11 items-center justify-center rounded-md border shadow-sm transition-all hover:bg-primary/10" title={t("products.aiAd")} aria-label={`${t("products.aiAd")}: ${p.name}`}>
                                    <Sparkles className="h-4 w-4 text-primary" />
                                  </button>
                                }
                              />
                            )}
                            {fbConnected && (
                              <button
                                onClick={() => setProductToShare(p)}
                                className="p-1.5 hover:bg-blue-50 rounded-md shadow-sm border border-blue-100 transition-all text-[#1877F2]"
                                title={t("products.postFacebook")} aria-label={`${t("products.postFacebook")}: ${p.name}`}
                              >
                                <Facebook className="h-4 w-4" />
                              </button>
                            )}
                            {ttConnected && (
                              <button
                                onClick={() => setProductToShareTikTok(p)}
                                className="p-1.5 hover:bg-black/10 rounded-md shadow-sm border transition-all text-foreground"
                                title={t("products.postTikTok")} aria-label={`${t("products.postTikTok")}: ${p.name}`}
                              >
                                <TikTokIcon className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </motion.tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </div>
          )}


          {hasMore && (
            <div className="flex justify-center pt-4">
              <Button 
                variant="outline" 
                onClick={handleLoadMore} 
                disabled={productsLoading}
                className="w-full md:w-auto min-w-[200px] h-10 rounded-lg bg-card border border-border/50 shadow-sm font-bold text-primary"
              >
                {productsLoading ? (
                  <Loader size={7} className="mr-2" />
                ) : (
                  <ChevronDown className="h-4 w-4 mr-2" />
                )}

                {t("products.showMore")}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Detail Dialog */}
      <Dialog open={!!detailProduct} onOpenChange={(v) => { if (!v) setDetailProduct(null); }}>
        <DialogContent className="max-w-lg w-[95vw] max-h-[90vh] overflow-y-auto rounded-3xl p-4 sm:p-6">
          <DialogHeader><DialogTitle>{t("products.detailTitle")}</DialogTitle></DialogHeader>
          {detailProduct && (
            <div className="space-y-4 mt-2">
              {(detailProduct.imageUrls?.length || detailProduct.imageUrl) && (
                <div className="flex gap-3 overflow-x-auto pb-3 scrollbar-hide snap-x">
                   {(detailProduct.imageUrls || [detailProduct.imageUrl]).map((url, idx) => (
                     url && <ProfessionalImage key={idx} src={url} className="h-40 w-40 rounded-xl border-2 border-muted/50 shadow-md shrink-0 snap-center" showZoom />
                   ))}
                </div>
              )}
              <div className="space-y-3 text-sm">
                <div className="flex justify-between border-b pb-2"><span className="text-muted-foreground">{t("products.name")}:</span><span className="font-bold">{detailProduct.name}</span></div>
                <div className="flex justify-between border-b pb-2"><span className="text-muted-foreground">{t("products.sellingPrice")}:</span><span className="font-bold">{formatTZS(detailProduct.sellingPrice)}</span></div>
                <div className="flex justify-between border-b pb-2"><span className="text-muted-foreground">{t("products.stock")}:</span><span className="font-bold">{getProductStock(detailProduct.id)?.quantity || 0}</span></div>
                {detailProduct.requiresImei && (
                  <button
                    type="button"
                    onClick={() => setSerialsProduct(detailProduct)}
                    className="flex w-full items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2.5 text-left transition-colors hover:bg-primary/10"
                  >
                    <ScanLine className="h-4 w-4 text-primary" />
                    <span className="flex-1 text-sm font-bold text-primary">{t("serials.title")}</span>
                  </button>
                )}
                {detailProduct.brand && <div className="flex justify-between border-b pb-2"><span className="text-muted-foreground">{t("products.brand")}:</span><span className="font-bold">{detailProduct.brand}</span></div>}
                {detailProduct.sku && <div className="flex justify-between border-b pb-2"><span className="text-muted-foreground">SKU:</span><span className="font-bold">{detailProduct.sku}</span></div>}
                {detailProduct.storeLocation && <div className="flex justify-between border-b pb-2"><span className="text-muted-foreground">{t("products.location") || "Eneo/Side"}:</span><span className="font-bold text-primary">{detailProduct.storeLocation}</span></div>}
                {detailProduct.prices && detailProduct.prices.length > 0 && (
                  <div className="pt-2">
                    <p className="text-muted-foreground mb-1.5 font-bold text-xs uppercase tracking-wider">Pricing Tiers (Viwango vya Bei):</p>
                    <div className="grid grid-cols-2 gap-2">
                      {detailProduct.prices.map((p, idx) => (
                        <div key={idx} className="bg-muted/40 p-2.5 rounded-xl border flex flex-col justify-center">
                          <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">{p.type}</span>
                          <span className="font-bold text-foreground mt-0.5">{formatTZS(p.price)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {detailProduct.description && (
                  <div className="pt-2">
                    <p className="text-muted-foreground mb-1">{t("products.description")}:</p>
                    <p className="bg-muted/30 p-2 rounded-md">{detailProduct.description}</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!productToDelete} onOpenChange={(open) => !open && setProductToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("common.areYouSure")}</AlertDialogTitle>
            <AlertDialogDescription>{t("common.deleteConfirmation")} <span className="font-bold">{productToDelete?.name}</span></AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-white hover:bg-destructive/90">{t("common.delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Facebook Post Confirmation */}
      <AlertDialog open={!!productToShare} onOpenChange={(open) => !open && !sharing && setProductToShare(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Facebook className="h-5 w-5 text-[#1877F2]" />
              Post to Facebook?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This will publish <span className="font-bold">{productToShare?.name}</span> to your connected Facebook Page.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={sharing}>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction 
              onClick={(e) => {
                e.preventDefault();
                if (productToShare) handlePostToFacebook(productToShare);
              }} 
              className="bg-[#1877F2] text-white hover:bg-[#1877F2]/90"
              disabled={sharing}
            >
              {sharing ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Share2 className="h-4 w-4 mr-2" />}
              Publish Now
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* TikTok pre-publish sheet (Content Sharing Guidelines compliant) */}
      <TikTokPublishDialog
        open={!!productToShareTikTok}
        onOpenChange={(open) => !open && setProductToShareTikTok(null)}
        product={productToShareTikTok}
        shopId={currentShopId || ""}
      />

      <TapToAddCatalogDialog
        shopId={currentShopId}
        open={catalogOpen}
        onOpenChange={setCatalogOpen}
      />

      <SerialsManagerDialog
        shopId={currentShopId}
        product={serialsProduct}
        open={!!serialsProduct}
        onOpenChange={(v) => { if (!v) setSerialsProduct(null); }}
      />
    </div>
  );
}
