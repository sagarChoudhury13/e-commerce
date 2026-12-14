"use client";

import { useEffect, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";

import { ProductCard } from "@/components/products/ProductCard"; // Adjust import path
import type { Product } from "@/types/index";

function SearchResultsContent() {
  const searchParams = useSearchParams();
  const query = searchParams.get("q");

  const [results, setResults] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
   async function fetchSearchResults() {
      if (!query) {
        setResults([]);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setError(null);
      try {
        // Public endpoint: no auth required (works through the /api proxy
        // with or without a session cookie).
        const res = await fetch(`/api/products/search?q=${encodeURIComponent(query)}`,{
            method: "GET",
            headers: {
          "Content-Type": "application/json",
        },
        });
        
        if (res.ok) {
          const data = await res.json();
          // Set the data directly, since your controller uses res.json(retrievedProducts)
          setResults(data);
        } else {
          const errData = await res.json().catch(() => null);
          setError(errData?.message || "Search failed. Please try again.");
        }
      } catch (error) {
        console.error("Search failed:", error);
        setError("Search failed. Please try again.");
      } finally {
        setIsLoading(false);
      }
    }

    fetchSearchResults();
  }, [query]);

  // Loading State
  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] space-y-4">
        <Loader2 className="h-10 w-10 animate-spin text-primary" />
        <p className="text-muted-foreground">Searching for "{query}"...</p>
      </div>
    );
  }

  // Error State (distinct from "no results")
  if (error) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] text-center space-y-4">
        <h2 className="text-3xl font-bold tracking-tight">Something went wrong</h2>
        <p className="text-muted-foreground max-w-md">
          {error}
        </p>
      </div>
    );
  }

  // Empty State
  if (results.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] text-center space-y-4">
        <h2 className="text-3xl font-bold tracking-tight">No results found</h2>
        <p className="text-muted-foreground max-w-md">
          We couldn't find any products matching <strong>"{query}"</strong>. Try checking your spelling or using more general terms.
        </p>
      </div>
    );
  }

  // Results Grid
  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between border-b pb-4">
        <h1 className="text-2xl md:text-3xl font-bold tracking-tight">
          Search Results for "{query}"
        </h1>
        <p className="text-muted-foreground text-sm font-medium">
          {results.length} {results.length === 1 ? 'Product' : 'Products'} Found
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
        {results.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </div>
    </div>
  );
}

// Next.js requires useSearchParams to be wrapped in a Suspense boundary
export default function SearchPage() {
  return (
    <main className="container mx-auto px-4 py-12 min-h-screen">
      <Suspense fallback={
        <div className="flex justify-center items-center min-h-[50vh]">
          <Loader2 className="h-10 w-10 animate-spin text-muted-foreground" />
        </div>
      }>
        <SearchResultsContent />
      </Suspense>
    </main>
  );
}