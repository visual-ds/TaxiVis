find_package(Boost REQUIRED COMPONENTS iostreams json filesystem)
find_package(Threads REQUIRED)

add_executable(taxivis_server main.cpp)
target_compile_features(taxivis_server PRIVATE cxx_std_17)
target_include_directories(taxivis_server PRIVATE ../../src/TaxiVis ${Boost_INCLUDE_DIRS})
target_link_libraries(taxivis_server PRIVATE Boost::iostreams Boost::json Boost::filesystem Threads::Threads)

if(BUILD_TESTING)
    set(SAMPLE ${CMAKE_CURRENT_SOURCE_DIR}/../../data/sample_merged_1.kdtrip)
    find_package(Python3 REQUIRED COMPONENTS Interpreter)
    add_test(NAME web_server_regression
        COMMAND ${Python3_EXECUTABLE} ${CMAKE_CURRENT_SOURCE_DIR}/../tests/server_regression.py
            $<TARGET_FILE:taxivis_server> ${SAMPLE})
    # How often the intervals for sampled data hold.
    add_executable(web_uncertainty_check ../tests/uncertainty_check.cpp)
    target_compile_features(web_uncertainty_check PRIVATE cxx_std_17)
    target_include_directories(web_uncertainty_check PRIVATE ../../src/TaxiVis ${Boost_INCLUDE_DIRS})
    target_link_libraries(web_uncertainty_check PRIVATE Boost::iostreams)
    add_test(NAME web_uncertainty_check COMMAND web_uncertainty_check ${SAMPLE})
    # The table of trips by neighborhood and hour against the trips counted one by one.
    add_executable(web_place_hours_check ../tests/place_hours_check.cpp)
    target_compile_features(web_place_hours_check PRIVATE cxx_std_17)
    target_include_directories(web_place_hours_check PRIVATE ../../src/TaxiVis ${Boost_INCLUDE_DIRS})
    target_link_libraries(web_place_hours_check PRIVATE Boost::iostreams Boost::json Threads::Threads)
    add_test(NAME web_place_hours_check COMMAND web_place_hours_check ${SAMPLE} ${CMAKE_CURRENT_SOURCE_DIR}/../../data/neighborhoods.txt)
    # Whether the search for unusual stretches tells what is planted from what is chance.
    add_executable(web_unusual_check ../tests/unusual_check.cpp)
    target_compile_features(web_unusual_check PRIVATE cxx_std_17)
    target_include_directories(web_unusual_check PRIVATE ../../src/TaxiVis ${Boost_INCLUDE_DIRS})
    target_link_libraries(web_unusual_check PRIVATE Boost::iostreams Boost::json Threads::Threads)
    add_test(NAME web_unusual_check COMMAND web_unusual_check)
    # Whether the search for the parts of a selection that stand apart tells a part that changed from chance.
    add_executable(web_why_check ../tests/why_check.cpp)
    target_compile_features(web_why_check PRIVATE cxx_std_17)
    target_include_directories(web_why_check PRIVATE ../../src/TaxiVis ${Boost_INCLUDE_DIRS})
    target_link_libraries(web_why_check PRIVATE Boost::iostreams Boost::json Threads::Threads)
    add_test(NAME web_why_check COMMAND web_why_check)
    # Whether the search for similar days finds the days that are alike.
    add_executable(web_similar_check ../tests/similar_check.cpp)
    target_compile_features(web_similar_check PRIVATE cxx_std_17)
    target_include_directories(web_similar_check PRIVATE ../../src/TaxiVis ${Boost_INCLUDE_DIRS})
    target_link_libraries(web_similar_check PRIVATE Boost::iostreams Boost::json Threads::Threads)
    add_test(NAME web_similar_check COMMAND web_similar_check)
    # The program that asks a language model to read a question, against a stand-in for the model: no request
    # leaves this computer. It needs Node and the packages of web/ask (npm ci there).
    find_program(NODE node)
    if(NODE AND EXISTS ${CMAKE_CURRENT_SOURCE_DIR}/../ask/node_modules)
        add_test(NAME web_ask_check COMMAND ${NODE} check.ts WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}/../ask)
    endif()
    # Holidays and kinds of day, against known dates and the weather file.
    add_executable(web_calendar_check ../tests/calendar_check.cpp)
    target_compile_features(web_calendar_check PRIVATE cxx_std_17)
    add_test(NAME web_calendar_check COMMAND web_calendar_check ${CMAKE_CURRENT_SOURCE_DIR}/../../data/weather_central_park.csv)
    # The desktop application is the reference for queries, plots, map layers and routes.
    find_package(Qt6 REQUIRED COMPONENTS Test)
    foreach(check query plot heat route)
        add_executable(web_${check}_parity ../tests/${check}_parity.cpp)
        target_include_directories(web_${check}_parity PRIVATE ../../src/TaxiVis ${Boost_INCLUDE_DIRS})
        target_link_libraries(web_${check}_parity PRIVATE taxivis_widgets Qt6::Test)
        add_test(NAME web_${check}_parity COMMAND web_${check}_parity)
    endforeach()
    target_compile_definitions(web_heat_parity PRIVATE
        TAXIVIS_NEIGHBORHOODS="${CMAKE_CURRENT_SOURCE_DIR}/../../data/neighborhoods.txt")
    set_tests_properties(web_server_regression web_query_parity web_plot_parity web_heat_parity web_route_parity PROPERTIES TIMEOUT 60 ENVIRONMENT
        "QT_QPA_PLATFORM=offscreen;TAXIVIS_DATA=${SAMPLE};TZ=America/Lima")
endif()
