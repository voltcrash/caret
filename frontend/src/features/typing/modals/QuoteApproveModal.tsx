import { Quote } from "@caret/schemas/quotes";
import { createForm } from "@tanstack/solid-form";
import { useQuery } from "@tanstack/solid-query";
import { format } from "date-fns/format";
import { JSXElement, createSignal, For, Show } from "solid-js";

import { AnimatedModal } from "#shared/components/common/animated-modal/AnimatedModal.tsx";
import { Button } from "#shared/components/common/Button.tsx";
import { Fa } from "#shared/components/common/Fa.tsx";
import { InputField } from "#shared/components/ui/form/InputField.tsx";
import { beginLoaderBar, withLoaderBar } from "#shared/states/loader-bar.ts";
import {
  showErrorNotification,
  showSuccessNotification,
} from "#shared/states/notifications.ts";
import { cn } from "#shared/utils/cn.ts";

import { operation } from "../../../data/operations";
import { getQueryClient } from "../../../data/queries";
import { getQuoteSubmissionsQueryOptions } from "../../../data/queries/quotes";

function QuoteApproveItem(props: {
  quote: Quote;
  onRemove: () => void;
}): JSXElement {
  const [disabled, setDisabled] = createSignal(false);

  const form = createForm(() => ({
    defaultValues: {
      text: props.quote.text,
      source: props.quote.source,
    },
  }));

  const isEdited = (): boolean => form.state.isDirty;

  const undo = (): void => {
    form.reset();
  };

  const approve = async (): Promise<void> => {
    if (!confirm("Are you sure?")) return;
    setDisabled(true);

    const quoteId = props.quote._id;
    const response = await withLoaderBar(async () =>
      operation("quotes.approveSubmission", {
        body: { quoteId },
      }),
    );

    if (!response.ok) {
      setDisabled(false);
      showErrorNotification("Failed to approve quote", { operation: response });
      return;
    }

    showSuccessNotification(`Quote approved. ${response.message ?? ""}`);
    props.onRemove();
  };

  const refuse = async (): Promise<void> => {
    if (!confirm("Are you sure?")) return;
    setDisabled(true);

    const quoteId = props.quote._id;
    const response = await withLoaderBar(async () =>
      operation("quotes.rejectSubmission", {
        body: { quoteId },
      }),
    );

    if (!response.ok) {
      setDisabled(false);
      showErrorNotification("Failed to refuse quote", { operation: response });
      return;
    }

    showSuccessNotification("Quote refused.");
    props.onRemove();
  };

  const editAndApprove = async (): Promise<void> => {
    if (!confirm("Are you sure?")) return;
    setDisabled(true);

    const quoteId = props.quote._id;
    const response = await withLoaderBar(async () =>
      operation("quotes.approveSubmission", {
        body: {
          quoteId,
          editText: form.state.values.text,
          editSource: form.state.values.source,
        },
      }),
    );

    if (!response.ok) {
      setDisabled(false);
      showErrorNotification("Failed to approve quote", { operation: response });
      return;
    }

    showSuccessNotification(
      `Quote edited and approved. ${response.message ?? ""}`,
    );
    props.onRemove();
  };

  return (
    <div class="bg-bg-secondary grid gap-2 rounded p-3">
      <form.Field
        name="text"
        children={(field) => (
          <textarea
            aria-label="Quote text"
            class="w-full rounded bg-bg p-2 text-text"
            value={field().state.value}
            onInput={(e) => field().handleChange(e.currentTarget.value)}
            onBlur={() => field().handleBlur()}
            disabled={disabled()}
          ></textarea>
        )}
      />
      <form.Field
        name="source"
        children={(field) => (
          <InputField
            class="w-full rounded bg-bg p-2 text-text"
            type="text"
            placeholder="Source"
            field={field}
            disabled={disabled()}
          />
        )}
      />
      <div class="flex gap-2">
        <Button
          variant="text"
          fa={{ icon: "fa-undo-alt", fixedWidth: true }}
          disabled={disabled() || !isEdited()}
          onClick={undo}
          balloon={{ text: "Undo changes", position: "left" }}
        />
        <Button
          variant="text"
          fa={{ icon: "fa-times", fixedWidth: true }}
          disabled={disabled()}
          onClick={() => void refuse()}
          balloon={{ text: "Refuse quote", position: "left" }}
        />
        <Show when={!isEdited()}>
          <Button
            variant="text"
            fa={{ icon: "fa-check", fixedWidth: true }}
            disabled={disabled()}
            onClick={() => void approve()}
            balloon={{ text: "Approve quote", position: "left" }}
          />
        </Show>
        <Show when={isEdited()}>
          <Button
            variant="text"
            fa={{ icon: "fa-pen", fixedWidth: true }}
            disabled={disabled()}
            onClick={() => void editAndApprove()}
            balloon={{ text: "Edit and approve quote", position: "left" }}
          />
        </Show>
      </div>
      <div class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-sub">
        <form.Field
          name="text"
          children={(field) => (
            <div class={cn(field().state.value.length < 60 && "text-error")}>
              <Fa icon="fa-ruler" fixedWidth /> {field().state.value.length}
            </div>
          )}
        />
        <div>
          <Fa icon="fa-globe-americas" fixedWidth /> {props.quote.language}
        </div>
        <div>
          <Fa icon="fa-calendar" fixedWidth />{" "}
          {format(new Date(props.quote.timestamp), "dd MMM yyyy HH:mm")}
        </div>
      </div>
    </div>
  );
}

export function QuoteApproveModal(): JSXElement {
  const quotes = useQuery(() => ({
    ...getQuoteSubmissionsQueryOptions(),
    enabled: false,
  }));

  const fetchQuotes = async (): Promise<void> => {
    const releaseLoader = beginLoaderBar();
    try {
      await quotes.refetch({ throwOnError: true });
    } catch (error) {
      showErrorNotification("Failed to get new quotes", { error });
    } finally {
      releaseLoader();
    }
  };

  const handleBeforeShow = (): void => {
    void fetchQuotes();
  };
  const removeQuote = (index: number): void => {
    getQueryClient().setQueryData(
      getQuoteSubmissionsQueryOptions().queryKey,
      (previous) => previous?.filter((_, i) => i !== index),
    );
  };

  return (
    <AnimatedModal
      id="QuoteApprove"
      title="Approve quotes"
      beforeShow={handleBeforeShow}
      modalClass="max-w-4xl"
    >
      <div class="flex items-center justify-end">
        <Button
          variant="text"
          fa={{ icon: "fa-sync-alt" }}
          text="Refresh list"
          onClick={() => {
            void fetchQuotes();
          }}
        />
      </div>
      <div class="grid gap-2">
        <For each={quotes.isFetching ? [] : (quotes.data ?? [])}>
          {(quote, index) => (
            <QuoteApproveItem
              quote={quote}
              onRemove={() => removeQuote(index())}
            />
          )}
        </For>
      </div>
    </AnimatedModal>
  );
}
