# TaxiVis++: literature since 2013

What changed in the fields around TaxiVis between its publication (IEEE TVCG, 2013)
and the end of 2026, as a base for deciding what to add to the tool. The plan that
came out of it is in [PLAN-WEB.md](../PLAN-WEB.md).

**How it was made.** On 2026-12-24, five assistants surveyed one theme each on the
web, two more checked that every reference exists with the metadata given, and two
drafted priorities from different points of view. Of the 60 references, 56 were
confirmed as cited and 4 had their metadata corrected (already applied below).
The summaries are the assistants' reading of the pages they opened: read the papers
before citing a claim from here.

**Limits.** No paper was found that lists the limitations of TaxiVis itself: the
gaps named here are inferred from what newer systems do. Most work on geospatial
agents is preprint only. Explanation engines from database research were not
covered by the survey, and matter for the "inverse queries" idea: the last
section, added on 2026-12-26 with the "Why" list of the tool, names five of them,
with metadata confirmed but without a reading of the papers.


## Scalable interactive querying and rendering of spatiotemporal data

In 2013 the scalable-querying problem was solved with bespoke, in-memory structures built for one task. TaxiVis used a k-d tree over memory-mapped trips and desktop OpenGL. In the same year, Nanocubes (IEEE TVCG) and imMens (EuroVis) showed the other main answer: pre-aggregated cubes or binned tiles, so that cost depends on screen resolution rather than record count. Both were custom engines, and neither handled arbitrary polygon selections.

Between 2017 and 2019 the field refined this in three ways. Raster Join (VLDB 2017) used GPU rasterization to aggregate points over arbitrary, user-drawn polygons, with an error-bounded variant. Optimistic visualization (CHI 2017) made approximation a user-experience question: show fast approximate answers, then verify them. Falcon (CHI 2019) added prefetching and indexing keyed to the view being brushed.

Since 2022 the custom engine has largely given way to general-purpose analytical SQL. DuckDB-Wasm (VLDB 2022) puts a columnar engine in the browser, and Mosaic (IEEE TVCG, VIS 2024) lets linked views declare queries that a coordinator optimizes. Mosaic Selections (2025) formalizes those selection optimizations. Progressive visualization has been surveyed and given a taxonomy (TVCG 2024). Rendering has begun to move from WebGL to WebGPU compute (Komon et al., 2025), and learned approximators such as NeuroSketch (SIGMOD 2023) answer range aggregates with neural networks and an error bound. By 2026, urban visual analytics is also moving to serverless browser toolkits (Autark, arXiv, April 2026).

For TaxiVis++, the question is no longer how to build a faster index. It is which general engine to build on, how to show approximation honestly, and how to keep every linked view interactive over 1-in-24 sampled data or the full data.


**Trends, and what each means for the tool**

- *From bespoke cubes to declarative query coordinators on general engines.* The C++ k-d tree server need not be the only engine. A TaxiVis++ can express each linked view (time series, histograms, small multiples, choropleth) as a query with selection predicates. A coordinator can then reuse pre-aggregated cubes for brushing, and fall back to the k-d tree for polygon and origin-destination selections.
- *Resolution-bounded interaction: latency depends on pixels, not records.* Linked brushing across maps, time and attributes should switch to a per-active-view index with low-resolution prefetch, so that dragging a time or attribute range stays smooth. This also gives a path to the full dataset rather than the 1-in-24 sample.
- *GPU rasterization for spatial aggregation over arbitrary polygons.* Arbitrary user-drawn regions, neighborhood choropleths (and the post-2016 taxi zones) can be aggregated by rasterization instead of per-point tests. The bounded variant fits an exploration mode in which the error bound is shown to the analyst.
- *Approximation and progressivity as first-class, honest interaction.* The sampling uncertainty that the re-implementation lacks is the natural place to start: confidence bands on counts and means, a 'refining' state in every view, and a one-click exact re-run. Learned range aggregators are a research option for a tiny client-side model, not a replacement for exact queries.
- *Analytics move into the browser: DuckDB-Wasm, columnar and cloud-native formats.* A serverless TaxiVis++ is possible for the sampled data, and a hybrid is possible for the full data: Parquet or GeoParquet on static storage, queried in the browser. It would also ease a move to post-2016 TLC data, which is distributed as Parquet.
- *WebGPU and the deck.gl-style stack replace desktop OpenGL.* The WebGL client could move binning, filtering and trajectory animation to WebGPU compute shaders, so that heat maps, grids and animation no longer wait on the server. A stable abstraction layer will keep the MapLibre and deck.gl investment.

**References**

- Lauro Lins, James T. Klosowski, Carlos Scheidegger. *Nanocubes for Real-Time Exploration of Spatiotemporal Datasets*. IEEE Transactions on Visualization and Computer Graphics (Dec. 2013), 2013. <https://typeset.io/papers/nanocubes-for-real-time-exploration-of-spatiotemporal-5ittxr7oa2>
- Zhicheng Liu, Biye Jiang, Jeffrey Heer. *imMens: Real-time Visual Querying of Big Data*. Computer Graphics Forum (EuroVis), 2013. <https://idl.uw.edu/papers/immens>
- Dominik Moritz, Danyel Fisher, Bolin Ding, Chi Wang. *Trust, but Verify: Optimistic Visualizations of Approximate Queries for Exploring Big Data*. ACM CHI, 2017. <https://www.microsoft.com/en-us/research/publication/trust-verify-optimistic-visualizations-approximate-queries-exploring-big-data-2/>
- Eleni Tzirita Zacharatou, Harish Doraiswamy, Anastasia Ailamaki, Cláudio T. Silva, Juliana Freire. *GPU rasterization for real-time spatial aggregation over arbitrary polygons*. Proceedings of the VLDB Endowment 11(3), 2017. <https://par.nsf.gov/biblio/10048453>
- Dominik Moritz, Bill Howe, Jeffrey Heer. *Falcon: Balancing Interactive Latency and Resolution Sensitivity for Scalable Linked Visualizations*. ACM CHI, 2019. <https://idl.uw.edu/papers/falcon>
- André Kohn, Dominik Moritz, Mark Raasveldt, Hannes Mühleisen, Thomas Neumann. *DuckDB-Wasm: Fast Analytical Processing for the Web*. Proceedings of the VLDB Endowment 15(12), 2022. <https://www.vldb.org/pvldb/vol15/p3574-kohn.pdf>
- Sepanta Zeighami, Cyrus Shahabi, Vatsal Sharan. *NeuroSketch: Fast and Approximate Evaluation of Range Aggregate Queries with Neural Networks*. ACM SIGMOD 2023 (arXiv:2211.10832), 2023. <https://par.nsf.gov/biblio/10431853>
- Alex Ulmer, Marco Angelini, Jean-Daniel Fekete, Jörn Kohlhammer, Thorsten May. *A Survey on Progressive Visualization*. IEEE Transactions on Visualization and Computer Graphics (presented at IEEE VIS 2024; DOI 10.1109/TVCG.2023.3346641), 2024. <https://www.ieeevis.org/year/2024/program/paper_v-tvcg-20233346641.html>
- Jeffrey Heer, Dominik Moritz. *Mosaic: An Architecture for Scalable & Interoperable Data Views*. IEEE Transactions on Visualization and Computer Graphics 30(1), pp. 436-446 (presented at IEEE VIS 2023), 2024. <https://content.ieeevis.org/year/2023/paper_v-full-1150.html>
- Jeffrey Heer, Dominik Moritz, Ron Pechuk. *Mosaic Selections: Managing and Optimizing User Selections for Scalable Data Visualization Systems*. arXiv:2507.19690 (listed in the IEEE VIS 2025 program), 2025. <https://arxiv.org/abs/2507.19690v1>
- Patrick Komon, Gerald Kimmersdorfer, Adam Celarek, Manuela Waldner. *Data-Driven Compute Overlays for Interactive Geographic Simulation and Visualization*. arXiv:2506.23364 (IEEE VIS 2025 short paper), 2025. <https://arxiv.org/abs/2506.23364>
- Lucas Alexandre, João Rulff, Talisson Souza, Gustavo Moreira, Daniel de Oliveira, Claudio Silva, Fabio Miranda, Marcos Lage. *Autark: A Serverless Toolkit for Prototyping Urban Visual Analytics Systems*. arXiv:2604.20759 (preprint, April 2026), 2026. <https://arxiv.org/pdf/2604.20759>

## Urban and mobility visual analytics after TaxiVis

In 2013 TaxiVis stood as a self-contained, single-dataset system. Its contribution was a visual query model backed by a fast custom index, tuned to one city and one data source. The following decade moved the field in four directions, based on the pages I could open. First, recognition: the paper received the 10-year VAST Test-of-Time award at IEEE VIS 2023, and its authors' group began to treat urban analytics as an ecosystem rather than as single tools. Second, scope: Data Polygamy (SIGMOD 2016) and Urban Pulse (TVCG 2017) shifted from querying one dataset to finding relationships and rhythms across hundreds of urban datasets. Voila (TVCG) added streaming anomaly detection with analyst feedback. Third, engineering: since 2023 the same community has built reusable infrastructure rather than bespoke systems. The Urban Toolkit uses a grammar, Curio a collaborative dataflow with provenance, and Autark (2026) a serverless toolkit explicitly designed for AI-assisted coding. Fourth, intent: Urbanite (VIS 2025) puts a large language model in front of a dataflow, so analysts state goals and then inspect, align and correct the generated workflow. In parallel, surveys (Deng et al. 2023; Miranda et al. 2024 for 3D) catalogue AI use, 3D and immersive views, and a persistent lack of empirical evaluation. The immersive re-imagining of TaxiVis (IEEE VR 2024) shows that its query model carries over to a space-time cube. A caveat: I found no paper that lists TaxiVis's limitations explicitly, and the immersive paper's abstract does not state any. The gaps below are my inference from what newer systems do.


**Trends, and what each means for the tool**

- *From one dataset to relationships among many urban datasets.* A TaxiVis++ should treat the trip layer as one of several linked layers and offer a place where the system suggests which external series (weather, events, other modes) co-vary with the current selection, with the significance test shown.
- *Event- and anomaly-guided exploration instead of purely query-driven.* Add a guided-exploration layer that proposes regions and time ranges worth querying and lets the analyst accept, reject or refine them, feeding that back into the ranking.
- *Flow visualisation as a design space with explicit readability trade-offs.* Offer several linked OD encodings (map flows, matrix, aggregated regions) over the same query result, chosen from the design space rather than a single map plus heat map.
- *Grammars, toolkits and dataflows replace monolithic systems.* Express each TaxiVis++ view and query as a declarative, serialisable specification (a dataflow or grammar document) so analyses are shareable, replayable and open to provenance and collaboration.
- *Natural-language and LLM-mediated intent, with alignment and provenance.* Add a natural-language entry point that compiles to the existing visual query model (regions, links, recurrent time, attributes) and shows the result as an editable query, so the analyst verifies it rather than trusting it.
- *3D and immersive urban analytics, with evidence still thin.* A browser space-time-cube view is a feasible and publishable addition, but it must come with a user evaluation because the survey flags a lack of empirical evidence.

**References**

- Nivan Ferreira, Jorge Poco, Huy T. Vo, Juliana Freire, Cláudio T. Silva. *Visual Exploration of Big Spatio-Temporal Urban Data: A Study of New York City Taxi Trips*. IEEE Transactions on Visualization and Computer Graphics 19(12), pp. 2149-2158, DOI 10.1109/TVCG.2013.226 (the TVCG 19(12) issue is the InfoVis 2013 issue, so the venue should read InfoVis 2013 / TVCG, not VAST). The 10-year VAST Test of Time Award is confirmed, awarded at IEEE VIS 2023, 2013. <https://aa.ieeevis.org/year/2023/info/awards/test-of-time-awards>
- Fernando Chirigati, Harish Doraiswamy, Theodoros Damoulas, Juliana Freire. *Data Polygamy: The Many-Many Relationships among Urban Spatio-Temporal Data Sets*. ACM SIGMOD 2016, 2016. <https://arxiv.org/pdf/1610.06978>
- Fabio Miranda, Harish Doraiswamy, Marcos Lage, Kai Zhao, Bruno Gonçalves, Luc Wilson, Mondrian Hsieh, Cláudio T. Silva. *Urban Pulse: Capturing the Rhythm of Cities*. IEEE TVCG 23(1), 2017. <https://arxiv.org/abs/1608.06949>
- Nan Cao, Chaoguang Lin, Qiuhan Zhu, Yu-Ru Lin, Xian Teng, Xidao Wen. *Voila: Visual Anomaly Detection and Monitoring with Streaming Spatiotemporal Data*. IEEE TVCG, 2017. <https://par.nsf.gov/biblio/10042066>
- Sarah Schöttler, Yalong Yang, Hanspeter Pfister, Benjamin Bach. *Visualizing and Interacting with Geospatial Networks: A Survey and Design Space*. Computer Graphics Forum, 2021. <https://arxiv.org/abs/2101.06322>
- Zikun Deng, Di Weng, Shuhan Liu, Yuan Tian, Mingliang Xu, Yingcai Wu. *A survey of urban visual analytics: Advances and future directions*. Computational Visual Media, 2023. <https://link.springer.com/content/pdf/10.1007/s41095-022-0275-7.pdf>
- Fabio Miranda, Thomas Ortner, Gustavo Moreira, Maryam Hosseini, Milena Vuckovic, Filip Biljecki, Claudio Silva, Marcos Lage, Nivan Ferreira. *The State of the Art in Visual Analytics for 3D Urban Data*. EuroVis 2024 STAR (Computer Graphics Forum), 2024. <https://arxiv.org/pdf/2404.15976>
- Gustavo Moreira, Maryam Hosseini, Carolina Veiga, Lucas Alexandre, Nicola Colaninno, Daniel de Oliveira, Nivan Ferreira, Marcos Lage, Fabio Miranda. *Curio: A Dataflow-Based Framework for Collaborative Urban Visual Analytics*. IEEE VIS 2024, 2024. <https://arxiv.org/pdf/2408.06139>
- Gustavo Moreira, Maryam Hosseini, Md Nafiul Alam Nipu, Marcos Lage, Nivan Ferreira, Fabio Miranda. *The Urban Toolkit: A Grammar-based Framework for Urban Visual Analytics*. IEEE VIS 2023 / IEEE TVCG 30(1), 2024. <https://arxiv.org/pdf/2308.07769>
- Jorge Wagner, Claudio T. Silva, Wolfgang Stuerzlinger, Luciana Nedel. *Reimagining TaxiVis through an Immersive Space-Time Cube metaphor and reflecting on potential benefits of Immersive Analytics for urban data exploration*. IEEE Conference on Virtual Reality and 3D User Interfaces (VR) 2024, 2024. <https://arxiv.org/abs/2402.00344v2>
- Gustavo Moreira, Leonardo Ferreira, Carolina Veiga, Maryam Hosseini, Fabio Miranda. *Urbanite: A Dataflow-Based Framework for Human-AI Interactive Alignment in Urban Visual Analytics*. IEEE VIS 2025, 2025. <https://arxiv.org/abs/2508.07390>
- Lucas Alexandre, João Rulff, Talisson Souza, Gustavo Moreira, Daniel de Oliveira, Claudio Silva, Fabio Miranda, Marcos Lage. *Autark: A Serverless Toolkit for Prototyping Urban Visual Analytics Systems*. arXiv preprint (cs.HC), 2026. <https://arxiv.org/pdf/2604.20759> (also above)

## Machine learning for spatiotemporal urban data inside visual analytics

In 2013, machine learning in urban visual analytics was mostly a back-end step. TaxiVis itself had none: the analyst was the model and chose regions, time windows and comparisons by hand. Statistics in that period meant aggregation, density estimation and classical anomaly detection. Around 2016-2018 two things changed. Time-series data mining produced scalable similarity primitives (the matrix profile), and visual analytics systems began to put anomaly detection on streaming spatiotemporal data inside the interface (Voila). In parallel, graph and recurrent deep models (DCRNN, STGCN) made city-scale demand and traffic forecasting accurate enough to be a baseline. From 2019 to 2023 the visual analytics community turned to the models themselves. It built tools to diagnose and explain spatiotemporal predictors, including the modifiable-areal-unit effect on forecasts, attention-based forecasters and Granger-causal analysis of urban time series. Since 2023 the centre of gravity has moved to pretrained foundation models. These are zero-shot time-series forecasters (TimesFM, Chronos, Moirai), urban and spatiotemporal foundation models and LLM-based spatiotemporal predictors (UrbanGPT), and surveys now treat them as the default direction. In 2025, visualization research began to formalize what-if analysis (PRAXA) and to build causal and counterfactual tools for traffic planning, although few of these systems have been run on city-scale taxi data. For a TaxiVis designed today, the practical lesson is that analysts no longer have to find every pattern by hand. The system can precompute expected-versus-observed baselines, surface anomalies, retrieve similar days or regions, and let the analyst test hypotheses. The main risk is trust. Each of these features needs uncertainty, provenance and the option to override the model.


**Trends, and what each means for the tool**

- *Similarity search and anomaly surfacing as built-in primitives.* Precompute, per region and per hour, a similarity index and an expected-value baseline. Expose 'find days like this one' and a ranked anomaly list that jumps the map and the time series to the selected event.
- *Deep spatiotemporal forecasting as the baseline for expected demand and flow.* An expected-versus-observed layer on the map and the time series can be backed by a spatiotemporal forecaster trained offline. Residuals, not raw counts, would then drive the heat maps and the anomaly ranking.
- *Foundation models for time series and for urban or spatiotemporal data.* A zero-shot baseline can be run for any region or time series the analyst selects, including selections never seen at training time, so a recomputed per-query baseline becomes feasible. Treat such outputs as a hypothesis with a visible error band rather than ground truth, and validate against the full-data forecaster.
- *Visual analytics for explaining and debugging spatiotemporal models.* If TaxiVis++ ships a forecaster, include a model-diagnostics view: error by region and time, sensitivity to the aggregation unit (grid or zone), and a way to inspect which neighbours or hours drove a prediction.
- *Causal, what-if and counterfactual analysis of urban data.* Add a lightweight what-if mode (for example, remove an area, shift a time window, change a baseline) and a Granger-style lead-lag view between regions, with explicit warnings that the output is predictive association, not proof of cause.
- *Analyst-steerable, natural-language and agentic interaction with models.* Let the analyst steer the model (accept, reject or relabel a flagged anomaly, pick the baseline) and let a language interface emit the declarative query or what-if spec, which the user can inspect and edit, instead of free-form answers.

**References**

- Chin-Chia Michael Yeh, Yan Zhu, Liudmila Ulanova, Nurjahan Begum, Yifei Ding, Hoang Anh Dau, Zachary Zimmerman, Diego Furtado Silva, Abdullah Mueen, Eamonn Keogh (full author order as shown in the search listing; not independently checked). *Time series joins, motifs, discords and shapelets: a unifying view that exploits the matrix profile*. Data Mining and Knowledge Discovery 32(1), pp. 83-123, 2018. <https://www.cs.ucr.edu/~eamonn/MP_journal.pdf>
- Nan Cao, Chaoguang Lin, Qiuhan Zhu, Yu-Ru Lin, Xian Teng, Xidao Wen. *Voila: Visual Anomaly Detection and Monitoring with Streaming Spatiotemporal Data*. IEEE TVCG 24(1), pp. 23-33 (online 2017), 2018. <https://par.nsf.gov/biblio/10042066> (also above)
- Yaguang Li, Rose Yu, Cyrus Shahabi, Yan Liu. *Diffusion Convolutional Recurrent Neural Network: Data-Driven Traffic Forecasting*. ICLR 2018, 2018. <https://iclr.cc/virtual/2018/poster/80>
- Wei Zeng, Chengqiao Lin, Juncong Lin, Jincheng Jiang, Jiazhi Xia, Cagatay Turkay, Wei Chen. *Revisiting the Modifiable Areal Unit Problem in Deep Traffic Prediction with Visual Analytics*. IEEE TVCG 27(2), pp. 839-848 (arXiv preprint 2020), 2021. <https://arxiv.org/abs/2007.15486v3>
- Zikun Deng, Di Weng, Xiao Xie, Jie Bao, Yu Zheng, Mingliang Xu, Wei Chen, Yingcai Wu. *Compass: Towards Better Causal Analysis of Urban Time Series*. IEEE VIS 2021 (published in IEEE TVCG), 2021. <https://content.ieeevis.org/year/2021/paper_v-full-1181.html>
- Seungmin Jin, Hyunwook Lee, Cheonbok Park, Hyeshin Chu, Yunwon Tae, Jaegul Choo, Sungahn Ko. *A Visual Analytics System for Improving Attention-based Traffic Forecasting Models*. IEEE VIS 2022, 2022. <https://content.ieeevis.org/year/2022/paper_v-full-1491.html>
- Abhimanyu Das, Weihao Kong, Rajat Sen, Yichen Zhou. *A decoder-only foundation model for time-series forecasting*. arXiv:2310.10688 (accepted at ICML 2024 according to the authors' Google Research page), 2023. <https://proceedings.mlr.press/v235/das24c.html>
- Abdul Fatir Ansari, Lorenzo Stella, Caner Turkmen, Xiyuan Zhang, Pedro Mercado, Huibin Shen, Oleksandr Shchur, Syama Sundar Rangapuram, Sebastian Pineda Arango, Shubham Kapoor, Jasper Zschiegner, Danielle C. Maddix, Hao Wang, Michael W. Mahoney, Kari Torkkola, Andrew Gordon Wilson, Michael Bohlke-Schneider, Yuyang Wang. *Chronos: Learning the Language of Time Series*. arXiv:2403.07815 (venue not stated on the arXiv page), 2024. <https://arxiv.org/abs/2403.07815>
- Weijia Zhang, Jindong Han, Zhao Xu, Hang Ni, Tengfei Lyu, Hao Liu, Hui Xiong. *Towards Urban General Intelligence: A Review and Outlook of Urban Foundation Models*. arXiv:2402.01749 (v1 Jan 2024, v3 Mar 2026; no venue listed), 2024. <https://arxiv.org/abs/2402.01749>
- Zhonghang Li, Lianghao Xia, Jiabin Tang, Yong Xu, Lei Shi, Long Xia, Dawei Yin, Chao Huang. *UrbanGPT: Spatio-Temporal Large Language Models*. KDD 2024, 2024. <https://arxiv.org/abs/2403.00813>
- Chanyoung Jung, Soobin Yim, Giwoong Park, Simon Oh, Yun Jang. *CATOM: Causal Topology Map for Spatiotemporal Traffic Analysis with Granger Causality in Urban Areas*. IEEE VIS 2025 (DOI points to IEEE TVCG), 2025. <https://aa.ieeevis.org/year/2025/program/paper_a049409b-b4a3-48ec-9f4e-83714ad50ba0.html>
- Sneha Gathani, Kevin Li, Raghav Thind, Sirui Zeng, Matthew Xu, Peter J. Haas, Cagatay Demiralp, Zhicheng Liu. *PRAXA: A Grammar for What-If Analysis*. arXiv:2510.09791 (cs.HC), 2025. <https://arxiv.org/abs/2510.09791>

## Natural-language, LLM and agent interfaces for visual analytics and geospatial analysis

In 2013 "natural language" and "insight" in visual analytics meant, at best, a keyword or grammar front end and hand-built statistical rankings. TaxiVis itself had neither. The user drew regions, picked time ranges and chose a chart. Between 2015 and 2019 the field built two separate lines of work. One was natural-language interfaces on top of a visualization, with probabilistic grammars and ambiguity widgets (Eviza), later surveyed as V-NLI (Shen et al., TVCG 2022). The other was visualization recommendation and automatic insight mining. It ranked charts with perceptual and statistical measures (Voyager) and mined significant patterns at scale (QuickInsights, which shipped in Power BI). A guidance model (Ceneda et al.) described how a system can orient, direct or prescribe. From 2023 on, LLMs replaced the grammar and the ranker. Benchmarks such as VisEval (VIS 2024 best paper) now score generated charts for validity, legality and readability. Systems like Data Formulator 2 pair a GUI with LLM-written data transformations and keep a branching history. In GIS, "Autonomous GIS" (2023 to 2025) puts an LLM at the core of geoprocessing workflows, and benchmarks such as GeoSQL-Eval test text-to-PostGIS. Storytelling moved from templates to LLM drafts, with human editing (DataTales). The newest work (2026) treats the vision-language model as an agent that operates the interface itself (WidgetVA). The main concern is trust. In the CHI 2024 study by Gu et al., analysts checked AI analyses either by procedure or by data, and the study recommends supporting both. For TaxiVis this means that its visual query model can become the grounded, inspectable target language for an LLM, instead of free-form code. Most of the 2025 and 2026 geospatial agent work I found is arXiv-only, so claims about it carry less weight than the peer-reviewed items.


**Trends, and what each means for the tool**

- *From grammar-based NLIs to LLM-generated visualizations.* Add an NL box that returns an edit to the existing view (regions, time ranges, attribute filters), not a new chart. Fuzzy terms such as 'near', 'rush hour' or 'long trip' should appear as editable ambiguity widgets, as Eviza did. Expose the app's state and actions as structured widgets so an agent can drive it, and so the same API can serve a benchmark.
- *Evaluation and benchmarks for LLM-generated visualization.* Build a small TaxiVis benchmark of NL requests with the expected query (region, time, attributes) and the expected chart. Run it on every model or prompt change, so the NL layer does not regress silently.
- *Autonomous GIS and text-to-spatial-query.* The k-d-tree query model is a good restricted target for an LLM, because it has a small, typed grammar that can be validated and always runs inside the interactive engine. Use free-form code generation (for example SQL over trip tables) only as a fallback that is sandboxed and labeled as such.
- *Visualization recommendation and automatic insight discovery.* After each query, a panel could propose 'what is unusual in this selection' (hours, boroughs, attributes) ranked by a significance and impact score, with the test shown. The LLM would only phrase the finding, and the number would come from the statistical code.
- *Guidance, mixed initiative and iteration history.* Treat the saved view state (already in the URL) as the unit of a branching analysis history. Make the AI's suggestions directing (alternatives to pick) by default and prescribing (applied automatically) only when the user asks.
- *Storytelling and the trust problem.* Every AI sentence or chart should link to the exact query and rows behind it, show the code or query in plain form, and offer both a 'what did it do' view and a 'check the data' view. Narratives should be built from saved views, with numbers inserted from query results rather than generated.

**References**

- Kanit Wongsuphasawat, Dominik Moritz, Anushka Anand, Jock Mackinlay, Bill Howe, Jeffrey Heer. *Voyager: Exploratory Analysis via Faceted Browsing of Visualization Recommendations*. IEEE InfoVis 2015 (also TVCG 2016), 2015. <https://dig.cmu.edu/publications/2015-voyager.html>
- Vidya Setlur, Sarah E. Battersby, Melanie Tory, Rich Gossweiler, Angel X. Chang. *Eviza: A Natural Language Interface for Visual Analysis*. ACM UIST, 2016. <https://www.doi.org/10.1145/2984511.2984588>
- Davide Ceneda, Theresia Gschwandtner, Thorsten May, Silvia Miksch, Hans-Jörg Schulz, Marc Streit, Christian Tominski. *Characterizing Guidance in Visual Analytics*. IEEE TVCG 23(1), 2017. <https://cvast.tuwien.ac.at/bibcite/reference/446>
- Rui Ding, Shi Han, Yong Xu, Haidong Zhang, Dongmei Zhang. *QuickInsights: Quick and Automatic Discovery of Insights from Multi-Dimensional Data*. ACM SIGMOD 2019 (industrial track), 2019. <https://www.microsoft.com/en-us/research/?p=588988>
- Leixian Shen, Enya Shen, Yuyu Luo, Xiaocong Yang, Xuming Hu, Xiongshuai Zhang, Zhiwei Tai, Jianmin Wang. *Towards Natural Language Interfaces for Data Visualization: A Survey*. IEEE TVCG (arXiv 2109.03506), 2022. <https://arxiv.org/abs/2109.03506>
- Nicole Sultanum, Arjun Srinivasan. *DataTales: Investigating the use of Large Language Models for Authoring Data-Driven Articles*. arXiv 2308.04076 (4-page preprint), 2023. <https://arxiv.org/abs/2308.04076>
- Ken Gu, Ruoxi Shang, Tim Althoff, Chenglong Wang, Steven M. Drucker. *How Do Analysts Understand and Verify AI-Assisted Data Analyses?*. CHI 2024, 2024. <https://arxiv.org/abs/2309.10947>
- Nan Chen, Yuge Zhang, Jiahang Xu, Kan Ren, Yuqing Yang. *VisEval: A Benchmark for Data Visualization in the Era of Large Language Models*. IEEE VIS 2024 (Best Paper Award), 2024. <https://aa.ieeevis.org/year/2024/program/paper_v-full-1332.html>
- Chenglong Wang, Bongshin Lee, Steven Drucker, Dan Marshall, Jianfeng Gao. *Data Formulator 2: Iterative Creation of Data Visualizations, with AI Transforming Data Along the Way*. arXiv 2408.16119 (a Microsoft Research listing and search results give CHI 2025; the arXiv page names no venue), 2025. <https://arxiv.org/abs/2408.16119v2>
- Shuyang Hou, Haoyue Jiao, Ziqi Liu, Lutong Xie, Guanyu Chen, Shaowen Wu, Xuefeng Guan, Huayi Wu. *GeoSQL-Eval: First Evaluation of LLMs on PostGIS-Based NL2GeoSQL Queries*. arXiv 2509.25264 (preprint), 2025. <https://arxiv.org/abs/2509.25264>
- Zhenlong Li, Huan Ning, Song Gao, Krzysztof Janowicz, Wenwen Li, et al. *GIScience in the Era of Artificial Intelligence: A Research Agenda Towards Autonomous GIS*. arXiv 2503.23633 (preprint), 2025. <https://arxiv.org/abs/2503.23633>
- Yutong Chen, Zhike Tang, Zhihao Mai, Zhihao Shuai, Danli Luo, Jing Xu, Weikai Yang. *WidgetVA: A Widget-Centric Framework and Benchmark for Agentic Visual Analytics*. arXiv 2609.24094 (preprint), 2026. <https://arxiv.org/pdf/2609.24094>

## Human-centred concerns and the changed data landscape

In 2013 TaxiVis treated the taxi data as a clean, exact, public resource: every aggregate was drawn as if it were truth, the data carried exact GPS endpoints, and evaluation meant case studies plus query speed. Between then and 2026 the human-centred side of the field changed in four ways. First, the data changed. The 2014 re-identification of medallions and drivers, and a 2016 study showing taxis can still be re-identified from spatio-temporal joins even with perfect pseudonyms, sit behind a TLC that now publishes Parquet files, taxi zones for for-hire trips, a separate high-volume for-hire (Uber/Lyft) dataset, and a congestion-pricing fee column from 2025. Second, privacy became a research topic of its own: differentially private trajectory synthesis, and interview studies of how visualization is used in differential privacy deployments. Third, the field now asks who is served and who is harmed: ride-hailing pricing is audited for neighbourhood bias, and fairness-oriented visualization systems have appeared. Fourth, how systems are built and judged changed. Uncertainty visualization has its own evaluation literature, provenance and notebooks are expected parts of analysis, screen-reader access has concrete design guidance, an immersive reimagining of TaxiVis itself exists, and evaluation practice is debated in terms of matching evidence to contribution. A TaxiVis++ should therefore be honest about its sample, careful about what it reveals, usable by more people, auditable and shareable, and ready for zone-level and for-hire data. Limits: several publisher pages returned errors, so some references were verified through Crossref, arXiv and author pages. I found no peer-reviewed, NYC-specific equity visualization paper.


**Trends, and what each means for the tool**

- *Uncertainty is shown, not hidden.* With a 1-in-24 sample, every count, mean fare and heat-map cell is an estimate. TaxiVis++ should attach intervals to aggregates, suppress or flag cells with too few sampled trips, and evaluate with decision-quality tasks, not only accuracy.
- *Privacy and ethics of mobility data became a design constraint.* Exact origin-destination point drawing and small-cell queries are a re-identification risk, especially for per-driver or per-medallion views. TaxiVis++ needs privacy-aware views (minimum counts, noise or synthetic modes) and should show analysts what the privacy setting costs in accuracy.
- *The data landscape moved to zones, for-hire vehicles and pricing policy.* A TaxiVis++ must ingest zone-based, multi-industry data, and handle schema drift across years. The 2009-2012 GPS data and the post-2016 zone data need a shared model, and the 2025 congestion fee makes a before/after policy analysis possible.
- *Equity and fairness analysis of ride services.* Add neighbourhood-level service and price comparisons across industries (yellow, green, high-volume for-hire), with census overlays. Treat this as an analysis mode with explicit metrics, and expect that the causal claims need caution.
- *Provenance, reproducibility and computational notebooks.* TaxiVis++ should log every query as a structured, replayable step, let analysts annotate it, and export the whole analysis as a notebook or query script. Provenance is not automatically enough, so the record must be readable by others.
- *Accessibility, immersive analytics and changed evaluation practice.* Give the web client a keyboard- and screen-reader-navigable structure for the map and plots, and plan a staged evaluation (expert use, task studies) matched to what TaxiVis++ claims. Immersive 3D is an optional extension, not a base requirement.

**References**

- Tobias Isenberg, Petra Isenberg, Jian Chen, Michael Sedlmair, Torsten Möller. *A Systematic Review on the Practice of Evaluating Visualization*. IEEE TVCG 19(12):2818-2827, 2013. <https://eprints.cs.univie.ac.at/3871>
- Eric D. Ragan, Alex Endert, Jibonananda Sanyal, Jian Chen. *Characterizing Provenance in Visualization and Data Analysis: An Organizational Framework of Provenance Types and Purposes*. IEEE TVCG 22(1) (presented at VAST 2015), 2016. <https://www.osti.gov/biblio/1286885-characterizing-provenance-visualization-data-analysis-organizational-framework-provenance-types-purposes>
- Marie Douriez, Harish Doraiswamy, Juliana Freire, Claudio T. Silva. *Anonymizing NYC Taxi Data: Does It Matter?*. 2016 IEEE International Conference on Data Science and Advanced Analytics (DSAA), 2016. <https://ieeexplore.ieee.org/document/7796899>
- Jessica Hullman, Xiaoli Qiao, Michael Correll, Alex Kale, Matthew Kay. *In Pursuit of Error: A Survey of Uncertainty Visualization Evaluation*. IEEE TVCG 25(1), pp. 903-913 (2019), presented at IEEE InfoVis 2018 (DOI 10.1109/TVCG.2018.2864889). The venue should read InfoVis 2018 (journal issue 2019), not InfoVis 2019, 2019. <https://www.tableau.com/research/publications/pursuit-error-survey-uncertainty-visualization-evaluation>
- Souti Chattopadhyay, Ishita Prasad, Austin Z. Henley, Anita Sarma, Titus Barik. *What's Wrong with Computational Notebooks? Pain Points, Needs, and Design Opportunities*. ACM CHI 2020, 2020. <https://www.microsoft.com/en-us/research/?p=641634>
- Jonathan Zong, Crystal Lee, Alan Lundgard, JiWoong Jang, Daniel Hajas, Arvind Satyanarayan. *Rich Screen Reader Experiences for Accessible Data Visualization*. Computer Graphics Forum (EuroVis 2022), 2022. <https://arxiv.org/abs/2205.04917>
- Yuntao Du, Yujia Hu, Zhikun Zhang, Ziquan Fang, Lu Chen, Baihua Zheng, Yunjun Gao. *LDPTrace: Locally Differentially Private Trajectory Synthesis*. PVLDB 16(8), VLDB 2023, 2023. <https://arxiv.org/abs/2302.06180>
- Feng Lin, Arran Zeyu Wang, Md Dilshadur Rahman, Danielle Albers Szafir, Ghulam Jilani Quadri. *Striking the Right Balance: Systematic Assessment of Evaluation Method Distribution Across Contribution Types*. IEEE BELIV 2024, 2024. <https://arxiv.org/abs/2408.16080>
- Jorge Wagner, Claudio T. Silva, Wolfgang Stuerzlinger, Luciana Nedel. *Reimagining TaxiVis through an Immersive Space-Time Cube metaphor and reflecting on potential benefits of Immersive Analytics for urban data exploration*. IEEE VR 2024, 2024. <https://arxiv.org/abs/2402.00344v2> (also above)
- Liudas Panavas, Amit Sarker, Sara Di Bartolomeo, Ali Sarvghad, Narges Mahyar, Cody Dunne. *Illuminating the Landscape of Differential Privacy: An Interview Study on the Use of Visualization in Real-World Deployments*. IEEE TVCG 2024 (DOI 10.1109/TVCG.2024.3427733), 2024. <https://vis.khoury.northeastern.edu/pubs/Panavas2024Illuminating>
- Nripsuta Ani Saxena, Wenbin Zhang, Cyrus Shahabi. *Unveiling and mitigating bias in ride-hailing pricing for equitable policy making*. AI and Ethics 5(2) (online 2024), 2024. <https://link.springer.com/article/10.1007/s43681-024-00498-3>
- New York City Taxi and Limousine Commission. *TLC Trip Record Data (official page and data dictionaries, including the High Volume FHV dictionary)*. NYC TLC official page (page undated; documents 2025 data, accessed Dec 2026), 2025. <https://www.nyc.gov/site/tlc/about/tlc-trip-record-data.page>

## Explaining the result of a query

Added on 2026-12-26, when the tool learnt to say why a selection is far from what
is usual (step 10 of the plan). It is not part of the survey above: the metadata
of these five references was confirmed in Crossref that day, by their DOI, but the
line on each is from memory of the paper, not from opening it. Read them before
citing a claim from here. A paper of 1999 at VLDB that the 2001 article below
extends could not be confirmed there and is not listed.

Database research has asked this question for some twenty-five years: given an
aggregate that surprises, which part of the data accounts for it? The answers are
predicates over the attributes of the rows, ranked by how much of the difference
each explains. Of the five below, the first works on the difference between two
cells of a data cube and the second on the outliers of a group-by query; the third
gives the notion a formal footing; MacroBase finds and explains the unusual in
streams of data; and DIFF makes the comparison of a test set with a control set an
operator of the query language.

**What it means for the tool.** The "Why" list is of this family, with three
choices of its own. The explanations are restricted to the conditions the visual
query model already has (a time, a region, a filter), so each one is a query the
analyst can see and edit, not a predicate to read. What is tested is the share a
part has of the selection against its shares in comparable times, with the same
robust range the rest of the tool uses, so sampling error and ordinary variation
are in the test. And a way of telling trips apart with no part to show is
reported as "alike", which is an answer too. What the tool does not do, and these
systems do: combine several attributes in one explanation, and search attributes
the analyst did not name.

**References**

- Sunita Sarawagi. *iDiff: Informative Summarization of Differences in Multidimensional Aggregates*. Data Mining and Knowledge Discovery 5(4), pp. 255-276, 2001. <https://doi.org/10.1023/A:1011494927464>
- Eugene Wu, Samuel Madden. *Scorpion: Explaining Away Outliers in Aggregate Queries*. Proceedings of the VLDB Endowment 6(8), pp. 553-564, 2013. <https://doi.org/10.14778/2536354.2536356>
- Sudeepa Roy, Dan Suciu. *A Formal Approach to Finding Explanations for Database Queries*. ACM SIGMOD 2014, pp. 1579-1590, 2014. <https://doi.org/10.1145/2588555.2588578>
- Peter Bailis, Edward Gan, Samuel Madden, Deepak Narayanan, Kexin Rong, Sahaana Suri. *MacroBase: Prioritizing Attention in Fast Data*. ACM SIGMOD 2017, pp. 541-556, 2017. <https://doi.org/10.1145/3035918.3035928>
- Firas Abuzaid, Peter Kraft, Sahaana Suri, Edward Gan, Eric Xu, Atul Shenoy, Asvin Ananthanarayan, John Sheu, Erik Meijer, Xi Wu, Jeff Naughton, Peter Bailis, Matei Zaharia. *DIFF: A Relational Interface for Large-Scale Data Explanation*. Proceedings of the VLDB Endowment 12(4), pp. 419-432, 2018. <https://doi.org/10.14778/3297753.3297761>
